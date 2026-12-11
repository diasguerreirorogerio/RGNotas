import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { passkeyChangedEmail } from '@/infra/external/email/email-templates';
import { EmailService } from '@/modules/email/application/email.service';
import { IAuthAuditEventRepository } from '../domain/auth-audit-event.repository';
import type { AuthAuditEventType } from '../domain/auth-audit-event';
import { deviceLabel } from '../domain/device';
import { IPasskeyRepository, type Passkey } from '../domain/passkey.repository';
import { AuthUserService } from './auth-user.service';

/** How long the browser has to answer a registration or a sign-in. */
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;
/** Passkeys one person may keep. */
export const PASSKEY_LIMIT = 10;
const RP_NAME = 'RGNotas';
const DEFAULT_APP_URL = 'https://rgnotas.rgconnect.tech/app';

export interface PasskeyView {
  id: string;
  name: string;
  /** Synced by the password manager, so it works on the person's other devices too. */
  synced: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PasskeyOptions<T> {
  challengeId: string;
  options: T;
}

const toView = (p: Passkey): PasskeyView => ({
  id: p.id,
  name: p.name,
  synced: p.backedUp,
  createdAt: p.createdAt.toISOString(),
  lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
});

const expired = () =>
  new UnauthorizedException({
    code: 'PASSKEY_CHALLENGE_EXPIRED',
    message: 'The passkey request expired: try again',
  });

const invalid = () =>
  new UnauthorizedException({
    code: 'PASSKEY_INVALID',
    message: 'This passkey could not be verified',
  });

/** Cleans a passkey name: single line, 1 to 60 characters. */
export function passkeyName(
  name: string | null | undefined,
  userAgent: string | null | undefined,
): string {
  const clean = (name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return clean || deviceLabel(userAgent).slice(0, 60);
}

/**
 * Passkeys (WebAuthn): sign-in with the fingerprint, face or PIN of the device, without the e-mail
 * code. Only the public key is kept. A sign-in with a passkey asks for user verification, so it
 * already counts as two steps and skips the authenticator code.
 */
@Injectable()
export class PasskeyService {
  private readonly logger = new Logger(PasskeyService.name);
  readonly rpId: string;
  readonly origins: string[];

  constructor(
    @Inject(IPasskeyRepository)
    private readonly repository: IPasskeyRepository,
    private readonly users: AuthUserService,
    private readonly config: ConfigService,
    @Optional()
    @Inject(IAuthAuditEventRepository)
    private readonly audit?: IAuthAuditEventRepository,
    @Optional() private readonly email?: EmailService,
  ) {
    const appUrl = new URL(config.get<string>('APP_URL') ?? DEFAULT_APP_URL);
    this.rpId =
      config.get<string>('AUTH_PASSKEY_RP_ID')?.trim() || appUrl.hostname;
    const origins = config.get<string>('AUTH_PASSKEY_ORIGINS');
    this.origins = origins
      ? origins
          .split(',')
          .map((origin) => origin.trim().replace(/\/+$/, ''))
          .filter(Boolean)
      : [appUrl.origin];
  }

  now(): Date {
    return new Date();
  }

  async list(authUserId: string): Promise<PasskeyView[]> {
    return (await this.repository.listForUser(authUserId)).map(toView);
  }

  async registrationOptions(
    authUserId: string,
  ): Promise<PasskeyOptions<PublicKeyCredentialCreationOptionsJSON>> {
    const user = await this.users.findById(authUserId);
    if (!user) throw invalid();
    const existing = await this.repository.listForUser(authUserId);
    if (existing.length >= PASSKEY_LIMIT)
      throw new ConflictException({
        code: 'PASSKEY_LIMIT',
        message: `Up to ${PASSKEY_LIMIT} passkeys per person`,
      });
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: this.rpId,
      userName: user.email,
      userDisplayName: user.name ?? user.email,
      userID: new TextEncoder().encode(authUserId),
      attestationType: 'none',
      excludeCredentials: existing.map((p) => ({
        id: p.credentialId,
        transports: p.transports,
      })),
      // Discoverable, so the sign-in needs no e-mail; verified with the fingerprint, face or PIN.
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
      },
      timeout: PASSKEY_CHALLENGE_TTL_MS,
    });
    const challengeId = await this.saveChallenge(
      'register',
      options.challenge,
      authUserId,
    );
    return { challengeId, options };
  }

  async register(
    authUserId: string,
    challengeId: string,
    response: RegistrationResponseJSON,
    name: string | null | undefined,
    userAgent: string | null,
  ): Promise<PasskeyView> {
    const challenge = await this.repository.takeChallenge(
      challengeId,
      'register',
      this.now(),
    );
    if (!challenge || challenge.authUserId !== authUserId) throw expired();
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: this.origins,
      expectedRPID: this.rpId,
      requireUserVerification: true,
    }).catch(() => null);
    if (!result?.verified) throw invalid();
    const info = result.registrationInfo;
    if (await this.repository.findByCredentialId(info.credential.id))
      throw new ConflictException({
        code: 'PASSKEY_ALREADY_REGISTERED',
        message: 'This passkey is already registered',
      });
    if ((await this.repository.listForUser(authUserId)).length >= PASSKEY_LIMIT)
      throw new ConflictException({
        code: 'PASSKEY_LIMIT',
        message: `Up to ${PASSKEY_LIMIT} passkeys per person`,
      });
    const passkey = await this.repository.create({
      id: randomUUID(),
      authUserId,
      credentialId: info.credential.id,
      publicKey: info.credential.publicKey,
      counter: info.credential.counter,
      transports: info.credential.transports ?? [],
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
      name: passkeyName(name, userAgent),
    });
    await this.record(authUserId, 'passkey_added', passkey);
    await this.notify(authUserId, 'added', passkey.name);
    return toView(passkey);
  }

  async rename(
    authUserId: string,
    id: string,
    name: string,
  ): Promise<PasskeyView> {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!clean)
      throw new BadRequestException({
        code: 'PASSKEY_NAME_INVALID',
        message: 'Give the passkey a name',
      });
    const passkey = await this.repository.rename(id, authUserId, clean);
    if (!passkey) throw notFound();
    return toView(passkey);
  }

  async remove(authUserId: string, id: string): Promise<void> {
    const passkey = await this.repository.remove(id, authUserId);
    if (!passkey) throw notFound();
    await this.record(authUserId, 'passkey_removed', passkey);
    await this.notify(authUserId, 'removed', passkey.name);
  }

  async loginOptions(): Promise<
    PasskeyOptions<PublicKeyCredentialRequestOptionsJSON>
  > {
    const options = await generateAuthenticationOptions({
      rpID: this.rpId,
      userVerification: 'required',
      timeout: PASSKEY_CHALLENGE_TTL_MS,
    });
    const challengeId = await this.saveChallenge(
      'login',
      options.challenge,
      null,
    );
    return { challengeId, options };
  }

  /** The user the passkey belongs to, once the signature checks out. */
  async verifyLogin(
    challengeId: string,
    response: AuthenticationResponseJSON,
  ): Promise<{ authUserId: string; passkeyId: string }> {
    const now = this.now();
    const challenge = await this.repository.takeChallenge(
      challengeId,
      'login',
      now,
    );
    if (!challenge) throw expired();
    const passkey = await this.repository.findByCredentialId(response.id);
    if (!passkey) throw invalid();
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: this.origins,
      expectedRPID: this.rpId,
      credential: {
        id: passkey.credentialId,
        publicKey: passkey.publicKey,
        counter: passkey.counter,
        transports: passkey.transports,
      },
      requireUserVerification: true,
    }).catch(() => null);
    if (!result?.verified) throw invalid();
    await this.repository.markUsed(
      passkey.id,
      result.authenticationInfo.newCounter,
      now,
    );
    return { authUserId: passkey.authUserId, passkeyId: passkey.id };
  }

  private async saveChallenge(
    purpose: 'register' | 'login',
    challenge: string,
    authUserId: string | null,
  ): Promise<string> {
    const id = randomUUID();
    await this.repository.saveChallenge({
      id,
      purpose,
      challenge,
      authUserId,
      expiresAt: new Date(this.now().getTime() + PASSKEY_CHALLENGE_TTL_MS),
    });
    return id;
  }

  private async record(
    authUserId: string,
    eventType: AuthAuditEventType,
    passkey: Passkey,
  ) {
    try {
      await this.audit?.save({
        id: randomUUID(),
        authUserId,
        eventType,
        clientId: 'rgnotas-web',
        sessionId: null,
        ipHash: null,
        userAgent: null,
        metadata: { passkeyId: passkey.id, name: passkey.name },
        createdAt: new Date(),
      });
    } catch (error) {
      this.logger.warn({
        event: 'passkey_audit_failed',
        authUserId,
        eventType,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Security e-mail. Best effort: never blocks the change. */
  private async notify(
    authUserId: string,
    change: 'added' | 'removed',
    name: string,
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
        passkeyChangedEmail({
          change,
          name,
          settingsUrl: `${base}/app/settings`,
        }),
      );
    } catch (error) {
      this.logger.warn({
        event: 'passkey_notice_failed',
        authUserId,
        change,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function notFound() {
  return new NotFoundException({
    code: 'PASSKEY_NOT_FOUND',
    message: 'Passkey not found',
  });
}
