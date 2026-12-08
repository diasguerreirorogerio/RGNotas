import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import {
  twoFactorChangedEmail,
  type TwoFactorChange,
} from '@/infra/external/email/email-templates';
import { EmailService } from '@/modules/email/application/email.service';
import { IAuthAuditEventRepository } from '../domain/auth-audit-event.repository';
import type { AuthAuditEventType } from '../domain/auth-audit-event';
import {
  ITwoFactorRepository,
  type TwoFactorChallenge,
  type TwoFactorRecord,
} from '../domain/two-factor.repository';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  matchTotp,
  otpauthUrl,
} from '../domain/totp';
import { AuthUserService } from './auth-user.service';
import { PlatformAdminPolicy } from './platform-admin.policy';

/** How long the second step of a sign-in stays open. */
export const TWO_FACTOR_CHALLENGE_TTL_MS = 10 * 60 * 1000;
/** Wrong codes allowed in one sign-in before it must start over. */
export const TWO_FACTOR_MAX_ATTEMPTS = 5;
const ISSUER = 'RGNotas';
const DEFAULT_APP_URL = 'https://rgnotas.rgconnect.tech/app';

export interface TwoFactorStatus {
  enabled: boolean;
  /** Platform admins must use it (AUTH_ADMIN_TWO_FACTOR_REQUIRED, on by default). */
  required: boolean;
  enabledAt: Date | null;
  recoveryCodesLeft: number;
}

export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
}

export interface PendingTwoFactorLogin {
  token: string;
  expiresAt: Date;
  /** The user has no authenticator yet and must set one up now (platform admin). */
  setupRequired: boolean;
}

export interface CompletedTwoFactorLogin {
  authUserId: string;
  isNewUser: boolean;
  userAgent: string;
  next: string | null;
  /** Only when the authenticator was set up in this sign-in. */
  recoveryCodes: string[] | null;
}

const invalidCode = () =>
  new BadRequestException({
    code: 'TWO_FACTOR_CODE_INVALID',
    message: 'Invalid verification code',
  });

const challengeExpired = () =>
  new UnauthorizedException({
    code: 'TWO_FACTOR_CHALLENGE_EXPIRED',
    message: 'The sign-in expired. Sign in again.',
  });

/**
 * Two-step verification with an authenticator app (TOTP). Optional for everyone, required for
 * platform admins. A sign-in that proved the e-mail (code or Google/GitHub) becomes a short-lived
 * challenge until the code of the app, or a recovery code, is given.
 */
@Injectable()
export class TwoFactorService {
  private readonly logger = new Logger(TwoFactorService.name);
  private readonly adminRequired: boolean;

  constructor(
    @Inject(ITwoFactorRepository)
    private readonly repository: ITwoFactorRepository,
    private readonly cipher: SecretsCipherService,
    private readonly admins: PlatformAdminPolicy,
    private readonly users: AuthUserService,
    private readonly config: ConfigService,
    @Optional()
    @Inject(IAuthAuditEventRepository)
    private readonly audit?: IAuthAuditEventRepository,
    @Optional() private readonly email?: EmailService,
  ) {
    this.adminRequired =
      (config.get<string>('AUTH_ADMIN_TWO_FACTOR_REQUIRED') ?? 'true')
        .trim()
        .toLowerCase() !== 'false';
  }

  async isRequired(authUserId: string): Promise<boolean> {
    if (!this.adminRequired) return false;
    return (await this.admins.resolve(authUserId)).isAdmin;
  }

  async isEnabled(authUserId: string): Promise<boolean> {
    return enabled(await this.repository.find(authUserId));
  }

  async status(authUserId: string): Promise<TwoFactorStatus> {
    const record = await this.repository.find(authUserId);
    return {
      enabled: enabled(record),
      required: await this.isRequired(authUserId),
      enabledAt: record?.enabledAt ?? null,
      recoveryCodesLeft: enabled(record)
        ? (record?.recoveryCodeHashes.length ?? 0)
        : 0,
    };
  }

  /** A new secret to scan; it only counts once a first code is confirmed with `enable`. */
  async startSetup(authUserId: string): Promise<TwoFactorSetup> {
    if (await this.isEnabled(authUserId))
      throw new BadRequestException({
        code: 'TWO_FACTOR_ALREADY_ENABLED',
        message: 'Two-step verification is already on',
      });
    const secret = generateTotpSecret();
    await this.repository.savePending(authUserId, this.cipher.encrypt(secret));
    return { secret, otpauthUrl: await this.otpauth(authUserId, secret) };
  }

  async enable(
    authUserId: string,
    code: string,
    now = new Date(),
  ): Promise<string[]> {
    const record = await this.repository.find(authUserId);
    if (enabled(record))
      throw new BadRequestException({
        code: 'TWO_FACTOR_ALREADY_ENABLED',
        message: 'Two-step verification is already on',
      });
    if (!record?.pendingSecretEncrypted)
      throw new BadRequestException({
        code: 'TWO_FACTOR_SETUP_MISSING',
        message: 'Start the setup first',
      });
    const secret = this.cipher.decrypt(record.pendingSecretEncrypted);
    return this.turnOn(authUserId, secret, code, now);
  }

  async disable(authUserId: string, code: string, now = new Date()) {
    if (await this.isRequired(authUserId))
      throw new ForbiddenException({
        code: 'TWO_FACTOR_REQUIRED',
        message: 'Platform admins must keep two-step verification on',
      });
    await this.requireCode(authUserId, code, now);
    await this.repository.remove(authUserId);
    await this.record(authUserId, 'mfa_disabled');
    await this.notify(authUserId, 'disabled');
  }

  async regenerateRecoveryCodes(
    authUserId: string,
    code: string,
    now = new Date(),
  ): Promise<string[]> {
    await this.requireCode(authUserId, code, now);
    const codes = generateRecoveryCodes();
    await this.repository.replaceRecoveryCodes(
      authUserId,
      codes.map(hashRecoveryCode),
    );
    await this.record(authUserId, 'mfa_recovery_codes_regenerated');
    await this.notify(authUserId, 'codes_regenerated');
    return codes;
  }

  /** Support removes a lost authenticator; the platform admin audit records who and why. */
  async resetByAdmin(authUserId: string): Promise<boolean> {
    const removed = await this.repository.remove(authUserId);
    if (removed) {
      await this.record(authUserId, 'mfa_reset');
      await this.notify(authUserId, 'reset');
    }
    return removed;
  }

  /** Whether a sign-in of this user needs the second step, and opens it. */
  async beginLogin(input: {
    authUserId: string;
    isNewUser: boolean;
    userAgent: string;
    next?: string | null;
    now?: Date;
  }): Promise<PendingTwoFactorLogin | null> {
    const on = await this.isEnabled(input.authUserId);
    const setupRequired = !on && (await this.isRequired(input.authUserId));
    if (!on && !setupRequired) return null;
    const now = input.now ?? new Date();
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + TWO_FACTOR_CHALLENGE_TTL_MS);
    await this.repository.createChallenge(
      {
        id: randomUUID(),
        authUserId: input.authUserId,
        isNewUser: input.isNewUser,
        userAgent: input.userAgent,
        next: input.next ?? null,
        setupSecretEncrypted: null,
        attempts: 0,
        expiresAt,
      },
      hashToken(token),
    );
    return { token, expiresAt, setupRequired };
  }

  async readChallenge(
    token: string | undefined,
    now = new Date(),
  ): Promise<{
    expiresAt: Date;
    setupRequired: boolean;
    next: string | null;
  }> {
    const challenge = await this.openChallenge(token, now);
    return {
      expiresAt: challenge.expiresAt,
      setupRequired: !(await this.isEnabled(challenge.authUserId)),
      next: challenge.next,
    };
  }

  /** The secret to scan during a setup required at sign-in. Asking again shows the same one. */
  async challengeSetup(
    token: string | undefined,
    now = new Date(),
  ): Promise<TwoFactorSetup> {
    const challenge = await this.openChallenge(token, now);
    if (await this.isEnabled(challenge.authUserId))
      throw new BadRequestException({
        code: 'TWO_FACTOR_ALREADY_ENABLED',
        message: 'Two-step verification is already on',
      });
    let secret: string;
    if (challenge.setupSecretEncrypted) {
      secret = this.cipher.decrypt(challenge.setupSecretEncrypted);
    } else {
      secret = generateTotpSecret();
      await this.repository.setChallengeSetupSecret(
        challenge.id,
        this.cipher.encrypt(secret),
      );
    }
    return {
      secret,
      otpauthUrl: await this.otpauth(challenge.authUserId, secret),
    };
  }

  /** Checks the code of the second step and closes the challenge: the caller opens the session. */
  async completeLogin(
    token: string | undefined,
    code: string,
    now = new Date(),
  ): Promise<CompletedTwoFactorLogin> {
    const challenge = await this.openChallenge(token, now);
    if (
      !(await this.repository.countAttempt(
        challenge.id,
        TWO_FACTOR_MAX_ATTEMPTS,
        now,
      ))
    ) {
      await this.repository.consumeChallenge(challenge.id, now);
      throw new UnauthorizedException({
        code: 'TWO_FACTOR_TOO_MANY_ATTEMPTS',
        message: 'Too many wrong codes. Sign in again.',
      });
    }

    let recoveryCodes: string[] | null = null;
    if (await this.isEnabled(challenge.authUserId)) {
      if (!(await this.verifyCode(challenge.authUserId, code, now))) {
        await this.record(challenge.authUserId, 'mfa_failed');
        throw invalidCode();
      }
    } else {
      if (!challenge.setupSecretEncrypted)
        throw new BadRequestException({
          code: 'TWO_FACTOR_SETUP_MISSING',
          message: 'Start the setup first',
        });
      const secret = this.cipher.decrypt(challenge.setupSecretEncrypted);
      recoveryCodes = await this.turnOn(
        challenge.authUserId,
        secret,
        code,
        now,
      );
    }
    if (!(await this.repository.consumeChallenge(challenge.id, now)))
      throw challengeExpired();
    return {
      authUserId: challenge.authUserId,
      isNewUser: challenge.isNewUser,
      userAgent: challenge.userAgent,
      next: challenge.next,
      recoveryCodes,
    };
  }

  private async openChallenge(
    token: string | undefined,
    now: Date,
  ): Promise<TwoFactorChallenge> {
    if (!token) throw challengeExpired();
    const challenge = await this.repository.findChallenge(
      hashToken(token),
      now,
    );
    if (!challenge) throw challengeExpired();
    return challenge;
  }

  private async turnOn(
    authUserId: string,
    secret: string,
    code: string,
    now: Date,
  ): Promise<string[]> {
    const step = matchTotp(secret, code.trim(), now, null);
    if (step === null) throw invalidCode();
    const codes = generateRecoveryCodes();
    await this.repository.enable(
      authUserId,
      this.cipher.encrypt(secret),
      step,
      codes.map(hashRecoveryCode),
      now,
    );
    await this.record(authUserId, 'mfa_enabled');
    await this.notify(authUserId, 'enabled');
    return codes;
  }

  private async requireCode(authUserId: string, code: string, now: Date) {
    if (!(await this.isEnabled(authUserId)))
      throw new BadRequestException({
        code: 'TWO_FACTOR_NOT_ENABLED',
        message: 'Two-step verification is off',
      });
    if (!(await this.verifyCode(authUserId, code, now))) {
      await this.record(authUserId, 'mfa_failed');
      throw invalidCode();
    }
  }

  /** The app's code (each one once) or an unused recovery code, which is then spent. */
  private async verifyCode(
    authUserId: string,
    code: string,
    now: Date,
  ): Promise<boolean> {
    const record = await this.repository.find(authUserId);
    if (!record?.secretEncrypted) return false;
    const typed = code.trim();
    if (/^\d{6}$/.test(typed)) {
      const secret = this.cipher.decrypt(record.secretEncrypted);
      const step = matchTotp(secret, typed, now, record.lastUsedStep);
      if (step === null) return false;
      return this.repository.useStep(authUserId, record.lastUsedStep, step);
    }
    if (!looksLikeRecoveryCode(typed)) return false;
    const used = await this.repository.useRecoveryCode(
      authUserId,
      hashRecoveryCode(typed),
    );
    if (used) {
      await this.record(authUserId, 'mfa_recovery_used');
      await this.notify(
        authUserId,
        'recovery_used',
        record.recoveryCodeHashes.length - 1,
      );
    }
    return used;
  }

  private async otpauth(authUserId: string, secret: string) {
    const user = await this.users.findById(authUserId);
    return otpauthUrl(ISSUER, user?.email ?? authUserId, secret);
  }

  private async record(authUserId: string, eventType: AuthAuditEventType) {
    try {
      await this.audit?.save({
        id: randomUUID(),
        authUserId,
        eventType,
        clientId: 'rgnotas-web',
        sessionId: null,
        ipHash: null,
        userAgent: null,
        metadata: null,
        createdAt: new Date(),
      });
    } catch (error) {
      this.logger.warn({
        event: 'two_factor_audit_failed',
        authUserId,
        eventType,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Security e-mail. Best effort: never blocks the change. */
  private async notify(
    authUserId: string,
    change: TwoFactorChange,
    codesLeft?: number,
  ) {
    if (!this.email) return;
    try {
      const user = await this.users.findById(authUserId);
      if (!user?.email) return;
      const base = (this.config.get<string>('APP_URL') ?? DEFAULT_APP_URL)
        .replace(/\/+$/, '')
        .replace(/\/app$/, '');
      await this.email.enqueueNotice(
        user.email,
        twoFactorChangedEmail({
          change,
          settingsUrl: `${base}/app/settings`,
          codesLeft,
        }),
      );
    } catch (error) {
      this.logger.warn({
        event: 'two_factor_notice_failed',
        authUserId,
        change,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function enabled(record: TwoFactorRecord | null): boolean {
  return Boolean(record?.secretEncrypted && record.enabledAt);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
