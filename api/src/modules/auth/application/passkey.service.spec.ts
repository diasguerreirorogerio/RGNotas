import type { ConfigService } from '@nestjs/config';
import type { EmailService } from '@/modules/email/application/email.service';
import type {
  IPasskeyRepository,
  Passkey,
  PasskeyChallenge,
} from '../domain/passkey.repository';
import { SoftAuthenticator } from '../testing/soft-authenticator';
import type { AuthUserService } from './auth-user.service';
import {
  PASSKEY_CHALLENGE_TTL_MS,
  PASSKEY_LIMIT,
  PasskeyService,
  passkeyName,
} from './passkey.service';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const ORIGIN = 'https://notas.example.com';
const RP = 'notas.example.com';

class MemoryPasskeys implements IPasskeyRepository {
  rows: Passkey[] = [];
  challenges: PasskeyChallenge[] = [];
  listForUser(authUserId: string) {
    return Promise.resolve(
      this.rows.filter((p) => p.authUserId === authUserId),
    );
  }
  findByCredentialId(credentialId: string) {
    return Promise.resolve(
      this.rows.find((p) => p.credentialId === credentialId) ?? null,
    );
  }
  create(passkey: Omit<Passkey, 'createdAt' | 'lastUsedAt'>) {
    const row = { ...passkey, createdAt: new Date(), lastUsedAt: null };
    this.rows.push(row);
    return Promise.resolve(row);
  }
  markUsed(id: string, counter: number, at: Date) {
    const row = this.rows.find((p) => p.id === id)!;
    Object.assign(row, { counter, lastUsedAt: at });
    return Promise.resolve();
  }
  rename(id: string, authUserId: string, name: string) {
    const row = this.rows.find(
      (p) => p.id === id && p.authUserId === authUserId,
    );
    if (!row) return Promise.resolve(null);
    row.name = name;
    return Promise.resolve(row);
  }
  remove(id: string, authUserId: string) {
    const row = this.rows.find(
      (p) => p.id === id && p.authUserId === authUserId,
    );
    if (!row) return Promise.resolve(null);
    this.rows = this.rows.filter((p) => p !== row);
    return Promise.resolve(row);
  }
  saveChallenge(challenge: PasskeyChallenge) {
    this.challenges.push(challenge);
    return Promise.resolve();
  }
  takeChallenge(id: string, purpose: 'register' | 'login', now: Date) {
    const found = this.challenges.find(
      (c) => c.id === id && c.purpose === purpose,
    );
    this.challenges = this.challenges.filter((c) => c !== found);
    return Promise.resolve(found && found.expiresAt > now ? found : null);
  }
}

function setup(env: Record<string, string> = {}) {
  const repo = new MemoryPasskeys();
  const config = {
    get: (key: string) => ({ APP_URL: `${ORIGIN}/app`, ...env })[key],
  } as unknown as ConfigService;
  const users = {
    findById: jest.fn((id: string) =>
      Promise.resolve(
        id === USER || id === OTHER
          ? { id, email: `${id.slice(0, 4)}@example.com`, name: 'Maria' }
          : null,
      ),
    ),
  } as unknown as AuthUserService;
  const audit = { save: jest.fn().mockResolvedValue(undefined) };
  const email = { enqueueNotice: jest.fn().mockResolvedValue(undefined) };
  const service = new PasskeyService(
    repo,
    users,
    config,
    audit,
    email as unknown as EmailService,
  );
  return { repo, service, audit, email };
}

async function registered(ctx = setup(), user = USER) {
  const device = new SoftAuthenticator(ORIGIN, RP);
  const { challengeId, options } = await ctx.service.registrationOptions(user);
  const view = await ctx.service.register(
    user,
    challengeId,
    device.register(options.challenge),
    'Celular',
    null,
  );
  return { ...ctx, device, view };
}

describe('passkeyName', () => {
  it('keeps one clean line of up to 60 characters, or names the device', () => {
    expect(passkeyName('  Meu\n  iPhone ', null)).toBe('Meu iPhone');
    expect(passkeyName('x'.repeat(80), null)).toHaveLength(60);
    expect(
      passkeyName(
        '',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
      ),
    ).toBe('Chrome no Windows');
  });
});

describe('PasskeyService', () => {
  it('signs for the host of APP_URL, or the configured site and origins', () => {
    expect(setup().service).toMatchObject({ rpId: RP, origins: [ORIGIN] });
    expect(
      setup({
        AUTH_PASSKEY_RP_ID: 'example.com',
        AUTH_PASSKEY_ORIGINS: 'https://a.example.com/, https://b.example.com',
      }).service,
    ).toMatchObject({
      rpId: 'example.com',
      origins: ['https://a.example.com', 'https://b.example.com'],
    });
  });

  it('asks for a discoverable, verified passkey and leaves out the ones already saved', async () => {
    const { service } = await registered();
    const { options } = await service.registrationOptions(USER);
    expect(options.rp).toEqual({ name: 'RGNotas', id: RP });
    expect(options.authenticatorSelection).toMatchObject({
      residentKey: 'required',
      userVerification: 'required',
    });
    expect(options.excludeCredentials).toHaveLength(1);
    expect(options.attestation).toBe('none');
  });

  it('registers a passkey with the real verification, records it and e-mails the person', async () => {
    const { view, repo, audit, email, device } = await registered();
    expect(view).toMatchObject({
      name: 'Celular',
      synced: false,
      lastUsedAt: null,
    });
    expect(repo.rows[0]).toMatchObject({
      authUserId: USER,
      credentialId: device.id,
      transports: ['internal'],
      deviceType: 'singleDevice',
    });
    expect(audit.save).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'passkey_added' }),
    );
    const [, message] = email.enqueueNotice.mock.calls[0] as [
      string,
      { subject: string; html: string },
    ];
    expect(message.subject).toBe('Nova passkey na sua conta');
    expect(message.html).toContain('Celular');
  });

  it('refuses a response for another site, a used challenge or another person', async () => {
    const ctx = setup();
    const device = new SoftAuthenticator(ORIGIN, RP);
    const first = await ctx.service.registrationOptions(USER);
    await expect(
      ctx.service.register(
        USER,
        first.challengeId,
        device.register(first.options.challenge, 'https://phishing.example'),
        null,
        null,
      ),
    ).rejects.toMatchObject({ response: { code: 'PASSKEY_INVALID' } });
    // The challenge was spent by the failed try.
    await expect(
      ctx.service.register(
        USER,
        first.challengeId,
        device.register(first.options.challenge),
        null,
        null,
      ),
    ).rejects.toMatchObject({
      response: { code: 'PASSKEY_CHALLENGE_EXPIRED' },
    });
    const second = await ctx.service.registrationOptions(USER);
    await expect(
      ctx.service.register(
        OTHER,
        second.challengeId,
        device.register(second.options.challenge),
        null,
        null,
      ),
    ).rejects.toMatchObject({
      response: { code: 'PASSKEY_CHALLENGE_EXPIRED' },
    });
    expect(ctx.repo.rows).toHaveLength(0);
  });

  it('refuses an expired challenge and a passkey without user verification', async () => {
    const ctx = setup();
    const { challengeId, options } =
      await ctx.service.registrationOptions(USER);
    jest
      .spyOn(ctx.service, 'now')
      .mockReturnValue(new Date(Date.now() + PASSKEY_CHALLENGE_TTL_MS + 1000));
    await expect(
      ctx.service.register(
        USER,
        challengeId,
        new SoftAuthenticator(ORIGIN, RP).register(options.challenge),
        null,
        null,
      ),
    ).rejects.toMatchObject({
      response: { code: 'PASSKEY_CHALLENGE_EXPIRED' },
    });
    jest.restoreAllMocks();
    const again = await ctx.service.registrationOptions(USER);
    await expect(
      ctx.service.register(
        USER,
        again.challengeId,
        new SoftAuthenticator(ORIGIN, RP, { uv: false }).register(
          again.options.challenge,
        ),
        null,
        null,
      ),
    ).rejects.toMatchObject({ response: { code: 'PASSKEY_INVALID' } });
  });

  it('keeps at most 10 passkeys per person', async () => {
    const ctx = setup();
    for (let i = 0; i < PASSKEY_LIMIT; i++)
      ctx.repo.rows.push({
        id: `p${i}`,
        authUserId: USER,
        credentialId: `c${i}`,
        publicKey: new Uint8Array(),
        counter: 0,
        transports: [],
        deviceType: 'multiDevice',
        backedUp: true,
        name: `P${i}`,
        createdAt: new Date(),
        lastUsedAt: null,
      });
    await expect(ctx.service.registrationOptions(USER)).rejects.toMatchObject({
      response: { code: 'PASSKEY_LIMIT' },
    });
  });

  it('signs in with the passkey and saves the counter, once per challenge', async () => {
    const { service, device, repo } = await registered();
    const { challengeId, options } = await service.loginOptions();
    expect(options).toMatchObject({ rpId: RP, userVerification: 'required' });
    expect(options.allowCredentials ?? []).toEqual([]);
    const response = device.login(options.challenge);
    await expect(service.verifyLogin(challengeId, response)).resolves.toEqual({
      authUserId: USER,
      passkeyId: repo.rows[0].id,
    });
    expect(repo.rows[0].counter).toBe(1);
    expect(repo.rows[0].lastUsedAt).toBeInstanceOf(Date);
    await expect(
      service.verifyLogin(challengeId, response),
    ).rejects.toMatchObject({
      response: { code: 'PASSKEY_CHALLENGE_EXPIRED' },
    });
  });

  it('refuses an unknown passkey, another origin and a replayed signature', async () => {
    const { service, device } = await registered();
    const stranger = new SoftAuthenticator(ORIGIN, RP);
    let next = await service.loginOptions();
    await expect(
      service.verifyLogin(
        next.challengeId,
        stranger.login(next.options.challenge),
      ),
    ).rejects.toMatchObject({ response: { code: 'PASSKEY_INVALID' } });
    next = await service.loginOptions();
    await expect(
      service.verifyLogin(
        next.challengeId,
        device.login(next.options.challenge, 'https://phishing.example'),
      ),
    ).rejects.toMatchObject({ response: { code: 'PASSKEY_INVALID' } });
    // A signature made for one challenge does not open another.
    const first = await service.loginOptions();
    const signed = device.login(first.options.challenge);
    next = await service.loginOptions();
    await expect(
      service.verifyLogin(next.challengeId, signed),
    ).rejects.toMatchObject({
      response: { code: 'PASSKEY_INVALID' },
    });
  });

  it('renames and removes only the person own passkeys, and e-mails on removal', async () => {
    const { service, view, email, audit } = await registered();
    await expect(service.rename(OTHER, view.id, 'X')).rejects.toMatchObject({
      response: { code: 'PASSKEY_NOT_FOUND' },
    });
    await expect(service.rename(USER, view.id, '   ')).rejects.toMatchObject({
      response: { code: 'PASSKEY_NAME_INVALID' },
    });
    expect((await service.rename(USER, view.id, ' Notebook ')).name).toBe(
      'Notebook',
    );
    await expect(service.remove(OTHER, view.id)).rejects.toMatchObject({
      response: { code: 'PASSKEY_NOT_FOUND' },
    });
    email.enqueueNotice.mockClear();
    await service.remove(USER, view.id);
    expect(await service.list(USER)).toEqual([]);
    expect(audit.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ eventType: 'passkey_removed' }),
    );
    const [, message] = email.enqueueNotice.mock.calls[0] as [
      string,
      { subject: string },
    ];
    expect(message.subject).toBe('Passkey removida');
  });

  it('never fails the change when the e-mail or the audit fails', async () => {
    const ctx = setup();
    ctx.email.enqueueNotice.mockRejectedValue(new Error('down'));
    ctx.audit.save.mockRejectedValue(new Error('down'));
    await expect(registered(ctx)).resolves.toBeDefined();
  });
});
