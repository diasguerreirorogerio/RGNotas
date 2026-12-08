import { ConfigService } from '@nestjs/config';
import {
  ITwoFactorRepository,
  type TwoFactorChallenge,
  type TwoFactorRecord,
} from '../domain/two-factor.repository';
import { totpCode, totpStep } from '../domain/totp';
import {
  TWO_FACTOR_MAX_ATTEMPTS,
  TwoFactorService,
} from './two-factor.service';

const USER = '11111111-1111-4111-8111-111111111111';
const ADMIN = '22222222-2222-4222-8222-222222222222';

/** Same rules as the Postgres repository, in memory. */
class MemoryRepository extends ITwoFactorRepository {
  users = new Map<string, TwoFactorRecord>();
  challenges = new Map<
    string,
    TwoFactorChallenge & { tokenHash: string; consumedAt: Date | null }
  >();

  find(id: string) {
    const row = this.users.get(id);
    return Promise.resolve(
      row ? { ...row, recoveryCodeHashes: [...row.recoveryCodeHashes] } : null,
    );
  }
  savePending(id: string, pending: string) {
    const row = this.users.get(id);
    this.users.set(id, {
      authUserId: id,
      secretEncrypted: row?.secretEncrypted ?? null,
      enabledAt: row?.enabledAt ?? null,
      lastUsedStep: row?.lastUsedStep ?? null,
      recoveryCodeHashes: row?.recoveryCodeHashes ?? [],
      pendingSecretEncrypted: pending,
    });
    return Promise.resolve();
  }
  enable(id: string, secret: string, step: number, hashes: string[], at: Date) {
    this.users.set(id, {
      authUserId: id,
      secretEncrypted: secret,
      pendingSecretEncrypted: null,
      enabledAt: at,
      lastUsedStep: step,
      recoveryCodeHashes: hashes,
    });
    return Promise.resolve();
  }
  useStep(id: string, previous: number | null, step: number) {
    const row = this.users.get(id);
    if (!row || row.lastUsedStep !== previous) return Promise.resolve(false);
    row.lastUsedStep = step;
    return Promise.resolve(true);
  }
  useRecoveryCode(id: string, hash: string) {
    const row = this.users.get(id);
    if (!row?.recoveryCodeHashes.includes(hash)) return Promise.resolve(false);
    row.recoveryCodeHashes = row.recoveryCodeHashes.filter((h) => h !== hash);
    return Promise.resolve(true);
  }
  replaceRecoveryCodes(id: string, hashes: string[]) {
    this.users.get(id)!.recoveryCodeHashes = hashes;
    return Promise.resolve();
  }
  remove(id: string) {
    return Promise.resolve(this.users.delete(id));
  }
  createChallenge(challenge: TwoFactorChallenge, tokenHash: string) {
    this.challenges.set(challenge.id, {
      ...challenge,
      tokenHash,
      consumedAt: null,
    });
    return Promise.resolve();
  }
  findChallenge(tokenHash: string, now: Date) {
    const found = [...this.challenges.values()].find(
      (c) => c.tokenHash === tokenHash && !c.consumedAt && c.expiresAt > now,
    );
    return Promise.resolve(found ? { ...found } : null);
  }
  setChallengeSetupSecret(id: string, secret: string) {
    this.challenges.get(id)!.setupSecretEncrypted = secret;
    return Promise.resolve();
  }
  countAttempt(id: string, max: number, now: Date) {
    const c = this.challenges.get(id);
    if (!c || c.consumedAt || c.expiresAt <= now || c.attempts >= max)
      return Promise.resolve(false);
    c.attempts++;
    return Promise.resolve(true);
  }
  consumeChallenge(id: string, now: Date) {
    const c = this.challenges.get(id);
    if (!c || c.consumedAt) return Promise.resolve(false);
    c.consumedAt = now;
    return Promise.resolve(true);
  }
}

function setup(env: Record<string, string> = {}) {
  const repository = new MemoryRepository();
  // Reversible stand-in for AES-GCM: what matters is that the secret is never stored as is.
  const cipher = {
    encrypt: (plain: string) => `enc:${Buffer.from(plain).toString('base64')}`,
    decrypt: (value: string) =>
      Buffer.from(value.slice(4), 'base64').toString('utf8'),
  };
  const admins = {
    resolve: jest.fn(async (id: string) => ({
      isAdmin: id === ADMIN,
      email: id === ADMIN ? 'admin@example.com' : 'ana@example.com',
    })),
  };
  const users = {
    findById: jest.fn(async (id: string) => ({
      id,
      email: id === ADMIN ? 'admin@example.com' : 'ana@example.com',
    })),
  };
  const audit = { save: jest.fn(async (event: unknown) => event) };
  const email = { enqueueNotice: jest.fn(async () => undefined) };
  const service = new TwoFactorService(
    repository,
    cipher as never,
    admins as never,
    users as never,
    new ConfigService(env),
    audit as never,
    email as never,
  );
  return { service, repository, audit, email };
}

const now = new Date('2026-12-08T12:00:00Z');
const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);
const codeFor = (secret: string, when: Date) =>
  totpCode(secret, totpStep(when));

async function turnOn(
  service: TwoFactorService,
  id = USER,
): Promise<{ secret: string; codes: string[] }> {
  const { secret } = await service.startSetup(id);
  const codes = await service.enable(id, codeFor(secret, now), now);
  return { secret, codes };
}

describe('TwoFactorService', () => {
  it('turns on after a first valid code, storing the secret encrypted and 10 hashed codes', async () => {
    const { service, repository, audit, email } = setup();
    const { secret, otpauthUrl } = await service.startSetup(USER);
    expect(otpauthUrl).toContain('otpauth://totp/RGNotas%3Aana%40example.com');
    await expect(service.enable(USER, '000000', now)).rejects.toMatchObject({
      response: { code: 'TWO_FACTOR_CODE_INVALID' },
    });
    const codes = await service.enable(USER, codeFor(secret, now), now);
    expect(codes).toHaveLength(10);
    const row = repository.users.get(USER)!;
    expect(row.secretEncrypted).not.toContain(secret);
    expect(row.recoveryCodeHashes).toHaveLength(10);
    expect(row.recoveryCodeHashes).not.toContain(codes[0]);
    expect(await service.status(USER)).toMatchObject({
      enabled: true,
      required: false,
      recoveryCodesLeft: 10,
    });
    expect(audit.save).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'mfa_enabled', authUserId: USER }),
    );
    expect(email.enqueueNotice).toHaveBeenCalledWith(
      'ana@example.com',
      expect.objectContaining({
        subject: expect.stringContaining('ativada'),
      }),
    );
  });

  it('does not open a second step for an account without it, and does for one with it', async () => {
    const { service } = setup();
    await expect(
      service.beginLogin({
        authUserId: USER,
        isNewUser: false,
        userAgent: 'x',
      }),
    ).resolves.toBeNull();
    await turnOn(service);
    const pending = await service.beginLogin({
      authUserId: USER,
      isNewUser: false,
      userAgent: 'magic-link',
      next: '/mcp/authorize?x=1',
      now,
    });
    expect(pending).toMatchObject({ setupRequired: false });
    expect(pending!.token).toHaveLength(43);
    expect(pending!.expiresAt).toEqual(later(600));
  });

  it('completes a sign-in with the app code, once, and never accepts the same code again', async () => {
    const { service } = setup();
    const { secret } = await turnOn(service);
    const login = async () =>
      (await service.beginLogin({
        authUserId: USER,
        isNewUser: false,
        userAgent: 'magic-link',
        next: '/app',
        now: later(60),
      }))!.token;
    const token = await login();
    const done = await service.completeLogin(
      token,
      codeFor(secret, later(60)),
      later(60),
    );
    expect(done).toMatchObject({
      authUserId: USER,
      userAgent: 'magic-link',
      next: '/app',
      recoveryCodes: null,
    });
    // The challenge is used up.
    await expect(
      service.completeLogin(token, codeFor(secret, later(90)), later(90)),
    ).rejects.toMatchObject({
      response: { code: 'TWO_FACTOR_CHALLENGE_EXPIRED' },
    });
    // The same code in a new sign-in is refused (replay).
    await expect(
      service.completeLogin(
        await login(),
        codeFor(secret, later(60)),
        later(61),
      ),
    ).rejects.toMatchObject({ response: { code: 'TWO_FACTOR_CODE_INVALID' } });
  });

  it('accepts each recovery code once and tells the user by e-mail', async () => {
    const { service, audit, email } = setup();
    const { codes } = await turnOn(service);
    const login = async () =>
      (await service.beginLogin({
        authUserId: USER,
        isNewUser: false,
        userAgent: 'x',
        now,
      }))!.token;
    await service.completeLogin(await login(), codes[3].toUpperCase(), now);
    expect((await service.status(USER)).recoveryCodesLeft).toBe(9);
    expect(audit.save).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'mfa_recovery_used' }),
    );
    expect(email.enqueueNotice).toHaveBeenLastCalledWith(
      'ana@example.com',
      expect.objectContaining({ text: expect.stringContaining('Restam 9') }),
    );
    await expect(
      service.completeLogin(await login(), codes[3], now),
    ).rejects.toMatchObject({ response: { code: 'TWO_FACTOR_CODE_INVALID' } });
  });

  it('closes the sign-in after 5 wrong codes', async () => {
    const { service } = setup();
    const { secret } = await turnOn(service);
    const { token } = (await service.beginLogin({
      authUserId: USER,
      isNewUser: false,
      userAgent: 'x',
      now,
    }))!;
    for (let i = 0; i < TWO_FACTOR_MAX_ATTEMPTS; i++)
      await expect(
        service.completeLogin(token, '000000', now),
      ).rejects.toMatchObject({
        response: { code: 'TWO_FACTOR_CODE_INVALID' },
      });
    await expect(
      service.completeLogin(token, codeFor(secret, later(30)), later(30)),
    ).rejects.toMatchObject({
      response: { code: 'TWO_FACTOR_TOO_MANY_ATTEMPTS' },
    });
    await expect(service.readChallenge(token, later(30))).rejects.toMatchObject(
      { response: { code: 'TWO_FACTOR_CHALLENGE_EXPIRED' } },
    );
  });

  it('expires the sign-in after 10 minutes', async () => {
    const { service } = setup();
    await turnOn(service);
    const { token } = (await service.beginLogin({
      authUserId: USER,
      isNewUser: false,
      userAgent: 'x',
      now,
    }))!;
    await expect(service.readChallenge(token, later(599))).resolves.toEqual({
      expiresAt: later(600),
      setupRequired: false,
      next: null,
    });
    await expect(
      service.readChallenge(token, later(600)),
    ).rejects.toMatchObject({
      response: { code: 'TWO_FACTOR_CHALLENGE_EXPIRED' },
    });
    await expect(service.readChallenge(undefined)).rejects.toMatchObject({
      response: { code: 'TWO_FACTOR_CHALLENGE_EXPIRED' },
    });
  });

  it('makes a platform admin set it up during the sign-in, and never turn it off', async () => {
    const { service, repository } = setup();
    const pending = (await service.beginLogin({
      authUserId: ADMIN,
      isNewUser: false,
      userAgent: 'x',
      now,
    }))!;
    expect(pending.setupRequired).toBe(true);
    await expect(
      service.completeLogin(pending.token, '123456', now),
    ).rejects.toMatchObject({ response: { code: 'TWO_FACTOR_SETUP_MISSING' } });
    const first = await service.challengeSetup(pending.token, now);
    // Asking again shows the same secret (a reload does not break the scanned one).
    expect((await service.challengeSetup(pending.token, now)).secret).toBe(
      first.secret,
    );
    const done = await service.completeLogin(
      pending.token,
      codeFor(first.secret, now),
      now,
    );
    expect(done.recoveryCodes).toHaveLength(10);
    expect(repository.users.get(ADMIN)?.enabledAt).toEqual(now);
    expect(await service.status(ADMIN)).toMatchObject({
      enabled: true,
      required: true,
    });
    await expect(
      service.disable(ADMIN, codeFor(first.secret, later(30)), later(30)),
    ).rejects.toMatchObject({ response: { code: 'TWO_FACTOR_REQUIRED' } });
  });

  it('lets the admin requirement be turned off by AUTH_ADMIN_TWO_FACTOR_REQUIRED=false', async () => {
    const { service } = setup({ AUTH_ADMIN_TWO_FACTOR_REQUIRED: 'false' });
    await expect(service.isRequired(ADMIN)).resolves.toBe(false);
    await expect(
      service.beginLogin({
        authUserId: ADMIN,
        isNewUser: false,
        userAgent: 'x',
      }),
    ).resolves.toBeNull();
  });

  it('turns off and regenerates codes only with a valid code', async () => {
    const { service, repository } = setup();
    const { secret, codes } = await turnOn(service);
    await expect(
      service.regenerateRecoveryCodes(USER, '000000', later(30)),
    ).rejects.toMatchObject({ response: { code: 'TWO_FACTOR_CODE_INVALID' } });
    const fresh = await service.regenerateRecoveryCodes(
      USER,
      codeFor(secret, later(30)),
      later(30),
    );
    expect(fresh).toHaveLength(10);
    expect(fresh).not.toEqual(codes);
    await expect(
      service.disable(USER, codes[0], later(60)),
    ).rejects.toMatchObject({ response: { code: 'TWO_FACTOR_CODE_INVALID' } });
    await service.disable(USER, fresh[0], later(60));
    expect(repository.users.has(USER)).toBe(false);
    expect((await service.status(USER)).enabled).toBe(false);
  });

  it('lets support remove it, telling the user', async () => {
    const { service, email } = setup();
    await turnOn(service);
    await expect(service.resetByAdmin(USER)).resolves.toBe(true);
    await expect(service.resetByAdmin(USER)).resolves.toBe(false);
    expect(email.enqueueNotice).toHaveBeenLastCalledWith(
      'ana@example.com',
      expect.objectContaining({ subject: expect.stringContaining('suporte') }),
    );
  });
});
