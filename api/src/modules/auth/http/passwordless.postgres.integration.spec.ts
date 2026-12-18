import type { AuthUser } from '../domain/auth-user';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Test } from '@nestjs/testing';
import {
  ValidationPipe,
  type INestApplication,
  type Type,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { EmailService } from '@/modules/email/application/email.service';
import { TenantMembershipOrmEntity } from '@/infra/persistence/typeorm/entities/tenant-membership.orm-entity';
import { PaymentSettingsService } from '@/modules/payment-settings/application/payment-settings.service';

const WELCOME_FREE_NOTES = 5;
import { PasswordlessWorkspaceService } from '../application/passwordless-workspace.service';
import { CookieSessionService } from '../application/cookie-session.service';
import { AuthUserOrmEntity } from '@/infra/persistence/typeorm/entities/auth.orm-entities';
import { TenantOrmEntity } from '@/infra/persistence/typeorm/entities/tenant.orm-entity';
import { TwoFactorService } from '../application/two-factor.service';
import { totpCode, totpStep } from '../domain/totp';
import { SoftAuthenticator } from '../testing/soft-authenticator';

const databaseUrl = process.env.MIGRATION_TEST_DATABASE_URL;
const redisUrl = process.env.AUTH_TEST_REDIS_URL;
const describeReal = databaseUrl && redisUrl ? describe : describe.skip;
const schema = `RGNotasAuth_${randomUUID().replaceAll('-', '')}`;

type FrontendResponse = {
  data: {
    challengeId: string;
    csrfToken: string;
    isNewUser: boolean;
    availableTenants: unknown[];
    context: { role: string };
    plan: { slug: string };
    apiKey: Record<string, unknown>;
    plaintext: string;
  };
};
const payload = (response: { body: unknown }): FrontendResponse =>
  response.body as FrontendResponse;

describeReal('Passwordless HTTP with real PostgreSQL and Redis', () => {
  let app: INestApplication;
  let db: DataSource;
  let challengeId: string;
  let cookie: string;
  let csrfToken: string;
  const email = `frontend-${randomUUID()}@example.com`;
  const origin = 'http://localhost:3000';
  const delivery = jest.fn<Promise<void>, [{ to: string; code: string }]>();
  const notices = jest
    .fn<Promise<void>, [string, { subject: string }]>()
    .mockResolvedValue(undefined);
  const previousEnv = { ...process.env };

  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      !url.pathname.endsWith('_test')
    ) {
      throw new Error('Use a local test database ending in _test');
    }
    const redis = new URL(redisUrl!);
    if (!['localhost', '127.0.0.1'].includes(redis.hostname))
      throw new Error('Use local Redis');
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl,
      DB_SCHEMA: schema,
      DB_SSL: 'false',
      DB_LOGGING: 'false',
      REDIS_URL: redisUrl,
      REDIS_KEY_PREFIX: schema,
      SENTRY_ENABLED: 'false',
      OTEL_ENABLED: 'false',
      CORS_ORIGINS: origin,
      AUTH_PASSKEY_RP_ID: 'localhost',
      AUTH_PASSKEY_ORIGINS: origin,
    });
    const setup = new DataSource(
      createTypeOrmOptions({
        url: databaseUrl!,
        schema,
        ssl: false,
        logging: false,
      }),
    );
    await setup.initialize();
    db = setup;
    await setup.query(`CREATE SCHEMA "${schema}"`);
    await setup.runMigrations();
    const { AppModule } = jest.requireActual<{ AppModule: Type<unknown> }>(
      '@/app.module',
    );
    delivery.mockResolvedValue();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DataSource)
      .useValue(db)
      .overrideProvider(EmailService)
      .useValue({
        enqueueOtp: delivery,
        enqueueWelcome: jest.fn().mockResolvedValue(undefined),
        enqueueNotice: notices,
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('v1');
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    await app
      .get(PaymentSettingsService)
      .save({ welcomeFreeNotes: WELCOME_FREE_NOTES }, null);
  }, 60_000);

  afterAll(async () => {
    const cleanup = db?.isInitialized
      ? db
      : new DataSource(
          createTypeOrmOptions({
            url: databaseUrl!,
            schema,
            ssl: false,
            logging: false,
          }),
        );
    try {
      if (!cleanup.isInitialized) await cleanup.initialize();
      await cleanup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      if (cleanup !== db && cleanup.isInitialized) await cleanup.destroy();
      await app?.close();
      if (db?.isInitialized) await db.destroy();
      process.env = previousEnv;
    }
  }, 20_000);

  it('requests a code at /v1, returns a challenge without secrets, and enforces cooldown', async () => {
    const issued = await request(app.getHttpServer() as Server)
      .post('/v1/auth/magic-link/request')
      .send({ email })
      .expect(200);
    challengeId = payload(issued).data.challengeId;
    expect(challengeId).toBeTruthy();
    expect(payload(issued).data).not.toHaveProperty('code');
    expect(delivery).toHaveBeenCalledTimes(1);
    const cooldown = await request(app.getHttpServer() as Server)
      .post('/v1/auth/magic-link/request')
      .send({ email })
      .expect(429);
    expect(cooldown.headers['retry-after']).toBeTruthy();
  });

  it('rejects wrong email, wrong code and missing challenge before creating an account', async () => {
    await request(app.getHttpServer() as Server)
      .post('/v1/auth/magic-link/verify')
      .send({ email, code: '123456' })
      .expect(400);
    const code = delivery.mock.calls[0][0].code;
    await request(app.getHttpServer() as Server)
      .post('/v1/auth/magic-link/verify')
      .send({ email: 'other@example.com', code, challengeId })
      .expect(401);
    const wrongCode = code === '000000' ? '000001' : '000000';
    await request(app.getHttpServer() as Server)
      .post('/v1/auth/magic-link/verify')
      .send({ email, code: wrongCode, challengeId })
      .expect(401);
    expect(await db.getRepository(AuthUserOrmEntity).count()).toBe(0);
  });

  it('verifies once, provisions a free workspace, and authenticates frontend requests by cookie', async () => {
    const body = { email, challengeId, code: delivery.mock.calls[0][0].code };
    const verified = await request(app.getHttpServer() as Server)
      .post('/v1/auth/magic-link/verify')
      .send(body)
      .expect(200);
    expect(payload(verified).data.isNewUser).toBe(true);
    csrfToken = payload(verified).data.csrfToken;
    cookie = verified.headers['set-cookie'][0].split(';')[0];
    expect(cookie).toMatch(/^gf_session_dev=/);
    const session = await request(app.getHttpServer() as Server)
      .get('/v1/auth/session')
      .set('Cookie', cookie)
      .expect(200);
    expect(payload(session).data.csrfToken).toBe(csrfToken);
    expect(payload(session).data.availableTenants).toHaveLength(1);
    expect(payload(session).data.context.role).toBe('admin');
    const billing = await request(app.getHttpServer() as Server)
      .get('/v1/billing/plan')
      .set('Cookie', cookie)
      .expect(200);
    expect(payload(billing).data.plan.slug).toBe('free');
    await request(app.getHttpServer() as Server)
      .post('/v1/auth/magic-link/verify')
      .send(body)
      .expect(401);
    const user = await db
      .getRepository(AuthUserOrmEntity)
      .findOneByOrFail({ email });
    await Promise.all([
      app.get(PasswordlessWorkspaceService).ensureWorkspace(user as AuthUser),
      app.get(PasswordlessWorkspaceService).ensureWorkspace(user as AuthUser),
    ]);
    expect(await db.getRepository(TenantMembershipOrmEntity).count()).toBe(1);
  });

  it('keeps private routes protected and registers API keys without exposing key hashes', async () => {
    for (const path of [
      '/v1/companies',
      '/v1/invoices',
      '/v1/companies/00000000-0000-4000-8000-000000000000/certificates',
      '/v1/auth/api-keys',
    ]) {
      await request(app.getHttpServer() as Server)
        .get(path)
        .expect(401);
      await request(app.getHttpServer() as Server)
        .get('/v1' + path)
        .expect(404);
    }
    const body = {
      name: 'Frontend test',
      environment: 'test',
      scope: 'full_access',
    };
    await request(app.getHttpServer() as Server)
      .post('/v1/auth/api-keys')
      .set('Cookie', cookie)
      .set('Origin', origin)
      .send(body)
      .expect(403);
    const created = await request(app.getHttpServer() as Server)
      .post('/v1/auth/api-keys')
      .set('Cookie', cookie)
      .set('Origin', origin)
      .set('x-csrf-token', csrfToken)
      .send(body)
      .expect(201);
    expect(payload(created).data.apiKey).not.toHaveProperty('keyHash');
    expect(payload(created).data.plaintext).toBeTruthy();
    await request(app.getHttpServer() as Server)
      .get('/v1/companies')
      .set('x-api-key', payload(created).data.plaintext)
      .expect(200);
  });

  it('revokes the session on logout and clears the same cookie issued by login', async () => {
    const response = await request(app.getHttpServer() as Server)
      .post('/v1/auth/session/logout')
      .set('Cookie', cookie)
      .set('Origin', origin)
      .set('x-csrf-token', csrfToken)
      .expect(204);
    expect(response.headers['set-cookie'][0]).toMatch(/^gf_session_dev=;/);
    await request(app.getHttpServer() as Server)
      .get('/v1/auth/session')
      .set('Cookie', cookie)
      .expect(401);
  });

  it('does not recreate inactive memberships or grant a second free note for the same person', async () => {
    const user = await db
      .getRepository(AuthUserOrmEntity)
      .findOneByOrFail({ email });
    await db
      .getRepository(TenantMembershipOrmEntity)
      .update({ authUserId: user.id }, { isActive: false });
    await expect(
      app.get(PasswordlessWorkspaceService).ensureWorkspace(user as AuthUser),
    ).rejects.toThrow('Tenant membership is inactive');
    // The same person again with an alias (`+tag`) gets a workspace of their own, but the
    // welcome notes were already claimed by `email`, so no second note is granted.
    const other = await db.getRepository(AuthUserOrmEntity).save({
      id: randomUUID(),
      email: email.replace('@', '+again@'),
      name: 'Test',
    });
    await app
      .get(PasswordlessWorkspaceService)
      .ensureWorkspace(other as AuthUser);
    expect(await db.getRepository(TenantOrmEntity).count()).toBe(2);
    expect(await db.getRepository(TenantMembershipOrmEntity).count()).toBe(2);
    const freeNotes = async (tenantId: string) =>
      Number(
        (
          await db.query<Array<{ n: string }>>(
            `SELECT COALESCE(sum(amount),0) AS n FROM "${schema}".credit_transactions WHERE tenant_id=$1 AND type='bonus'`,
            [tenantId],
          )
        )[0].n,
      );
    expect(await freeNotes(user.id)).toBe(WELCOME_FREE_NOTES);
    expect(await freeNotes(other.id)).toBe(0);
  });

  it('never reopens a session that was revoked while a tenant switch was in flight', async () => {
    const sessions = app.get(CookieSessionService);
    const user = await db
      .getRepository(AuthUserOrmEntity)
      .findOneByOrFail({ email });
    const { session } = await sessions.createSession({
      authUserId: user.id,
      activeTenantId: user.id,
      userAgent: null,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    // The switch holds the row it loaded before the logout committed.
    await sessions.revokeSession(session.id);
    await expect(
      sessions.switchTenant({ ...session }, user.id),
    ).rejects.toMatchObject({ status: 401 });
    const rows = await db.query<Array<{ revoked_at: Date | null }>>(
      `SELECT revoked_at FROM "${schema}".auth_sessions WHERE id = $1`,
      [session.id],
    );
    expect(rows[0].revoked_at).not.toBeNull();
  });

  it('asks for the authenticator code after the e-mail code when two-step verification is on', async () => {
    const server = app.getHttpServer() as Server;
    const person = `two-step-${randomUUID()}@example.com`;
    const signIn = async () => {
      const issued = await request(server)
        .post('/v1/auth/magic-link/request')
        .send({ email: person })
        .expect(200);
      const code = delivery.mock.calls.at(-1)![0].code;
      return request(server)
        .post('/v1/auth/magic-link/verify')
        .send({
          email: person,
          challengeId: payload(issued).data.challengeId,
          code,
        })
        .expect(200);
    };
    const user = await db.getRepository(AuthUserOrmEntity).save({
      id: randomUUID(),
      email: person,
      name: 'Two step',
    });
    const twoFactor = app.get(TwoFactorService);
    const { secret } = await twoFactor.startSetup(user.id);
    const earlier = new Date(Date.now() - 60_000);
    await twoFactor.enable(
      user.id,
      totpCode(secret, totpStep(earlier)),
      earlier,
    );

    const pending = await signIn();
    const body = pending.body as {
      data: { twoFactorRequired: boolean; setupRequired: boolean };
    };
    expect(body.data).toMatchObject({
      twoFactorRequired: true,
      setupRequired: false,
    });
    const cookies = pending.headers['set-cookie'] as unknown as string[];
    expect(cookies).toHaveLength(1);
    const challenge = cookies[0].split(';')[0];
    expect(challenge).toMatch(/^gf_two_factor_dev=/);
    await request(server)
      .post('/v1/auth/two-factor/challenge/verify')
      .set('Cookie', challenge)
      .set('Origin', origin)
      .send({
        code:
          '000000' === totpCode(secret, totpStep(new Date()))
            ? '111111'
            : '000000',
      })
      .expect(400);
    const verified = await request(server)
      .post('/v1/auth/two-factor/challenge/verify')
      .set('Cookie', challenge)
      .set('Origin', origin)
      .send({ code: totpCode(secret, totpStep(new Date())) })
      .expect(200);
    const issued = verified.headers['set-cookie'] as unknown as string[];
    expect(
      issued.some((value) => value.startsWith('gf_two_factor_dev=;')),
    ).toBe(true);
    const session = issued
      .find((value) => value.startsWith('gf_session_dev='))!
      .split(';')[0];
    await request(server)
      .get('/v1/auth/session')
      .set('Cookie', session)
      .expect(200);
    // The challenge is spent once it opened a session.
    await request(server)
      .post('/v1/auth/two-factor/challenge/verify')
      .set('Cookie', challenge)
      .set('Origin', origin)
      .send({ code: totpCode(secret, totpStep(new Date())) })
      .expect(401);
  });

  it('registers a passkey in a session and then signs in with it alone, no e-mail code', async () => {
    const server = app.getHttpServer() as Server;
    const person = `passkey-${randomUUID()}@example.com`;
    const issued = await request(server)
      .post('/v1/auth/magic-link/request')
      .send({ email: person })
      .expect(200);
    const verified = await request(server)
      .post('/v1/auth/magic-link/verify')
      .send({
        email: person,
        challengeId: payload(issued).data.challengeId,
        code: delivery.mock.calls.at(-1)![0].code,
      })
      .expect(200);
    const own = (
      verified.headers['set-cookie'] as unknown as string[]
    )[0].split(';')[0];
    const csrf = payload(verified).data.csrfToken;
    const mutate = (path: string) =>
      request(server)
        .post(path)
        .set('Cookie', own)
        .set('Origin', origin)
        .set('x-csrf-token', csrf);

    // Settings → Passkeys: the browser creates the key and the API keeps the public part.
    const device = new SoftAuthenticator(origin, 'localhost');
    const options = await mutate('/v1/auth/passkeys/register/options').expect(
      200,
    );
    const { challengeId, options: creation } = (
      options.body as {
        data: {
          challengeId: string;
          options: { challenge: string; rp: { id: string } };
        };
      }
    ).data;
    expect(creation.rp.id).toBe('localhost');
    await mutate('/v1/auth/passkeys/register')
      .send({
        challengeId,
        response: device.register(creation.challenge),
        name: 'Notebook',
      })
      .expect(200);
    const listed = await request(server)
      .get('/v1/auth/passkeys')
      .set('Cookie', own)
      .expect(200);
    expect((listed.body as { data: Array<{ name: string }> }).data).toEqual([
      expect.objectContaining({ name: 'Notebook', lastUsedAt: null }),
    ]);
    expect(notices.mock.calls.at(-1)![1].subject).toBe(
      'Nova passkey na sua conta',
    );

    // The login page: no e-mail, no cookie, only the passkey.
    const signIn = async () => {
      const started = await request(server)
        .post('/v1/auth/passkeys/login/options')
        .set('Origin', origin)
        .expect(200);
      return (
        started.body as {
          data: { challengeId: string; options: { challenge: string } };
        }
      ).data;
    };
    const login = await signIn();
    await request(server)
      .post('/v1/auth/passkeys/login')
      .set('Origin', origin)
      .send({
        challengeId: login.challengeId,
        response: new SoftAuthenticator(origin, 'localhost').login(
          login.options.challenge,
        ),
      })
      .expect(401);
    const second = await signIn();
    const opened = await request(server)
      .post('/v1/auth/passkeys/login')
      .set('Origin', origin)
      .set(
        'User-Agent',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1',
      )
      .send({
        challengeId: second.challengeId,
        response: device.login(second.options.challenge),
        next: '/accept-invite?token=abc',
      })
      .expect(200);
    expect(opened.body).toMatchObject({
      data: { next: '/accept-invite?token=abc', isNewUser: false },
    });
    const session = (opened.headers['set-cookie'] as unknown as string[])
      .find((value) => value.startsWith('gf_session_dev='))!
      .split(';')[0];
    await request(server)
      .get('/v1/auth/session')
      .set('Cookie', session)
      .expect(200);
    const sessions = await request(server)
      .get('/v1/auth/sessions')
      .set('Cookie', session)
      .expect(200);
    expect(
      (
        sessions.body as {
          data: Array<{ current: boolean; loginMethod: string }>;
        }
      ).data.find((row) => row.current),
    ).toMatchObject({ loginMethod: 'passkey' });
    // The challenge of a sign-in is used once.
    await request(server)
      .post('/v1/auth/passkeys/login')
      .set('Origin', origin)
      .send({
        challengeId: second.challengeId,
        response: device.login(second.options.challenge),
      })
      .expect(401);
  });

  it('keeps several browsers signed in, lists them, ends one or all the others and warns about a new device', async () => {
    const server = app.getHttpServer() as Server;
    const person = `devices-${randomUUID()}@example.com`;
    const chrome =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const safari =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    const user = await db.getRepository(AuthUserOrmEntity).save({
      id: randomUUID(),
      email: person,
      name: 'Devices',
    });
    await app
      .get(PasswordlessWorkspaceService)
      .ensureWorkspace(user as AuthUser);
    const { session: first } = await app
      .get(CookieSessionService)
      .createSession({
        authUserId: user.id,
        activeTenantId: user.id,
        userAgent: chrome,
        loginMethod: 'magic-link',
        expiresAt: new Date(Date.now() + 3_600_000),
      });
    notices.mockClear();

    const issued = await request(server)
      .post('/v1/auth/magic-link/request')
      .send({ email: person })
      .expect(200);
    const verified = await request(server)
      .post('/v1/auth/magic-link/verify')
      .set('User-Agent', safari)
      .send({
        email: person,
        challengeId: payload(issued).data.challengeId,
        code: delivery.mock.calls.at(-1)![0].code,
      })
      .expect(200);
    const own = verified.headers['set-cookie'][0].split(';')[0];
    const csrf = payload(verified).data.csrfToken;
    expect(notices).toHaveBeenCalledTimes(1);
    expect(notices.mock.calls[0][0]).toBe(person);
    expect(notices.mock.calls[0][1].subject).toContain('Novo acesso');

    type Device = {
      id: string;
      browser: string | null;
      os: string | null;
      current: boolean;
      loginMethod: string | null;
    };
    const list = async () =>
      (
        (
          await request(server)
            .get('/v1/auth/sessions')
            .set('Cookie', own)
            .expect(200)
        ).body as { data: Device[] }
      ).data;
    const devices = await list();
    expect(devices).toHaveLength(2);
    expect(devices.find((d) => d.current)).toMatchObject({
      browser: 'Safari',
      os: 'iOS',
      loginMethod: 'magic-link',
    });
    expect(devices.find((d) => !d.current)).toMatchObject({
      id: first.id,
      browser: 'Chrome',
    });
    const mutate = (method: 'post' | 'delete', path: string) =>
      request(server)
        [method](path)
        .set('Cookie', own)
        .set('Origin', origin)
        .set('x-csrf-token', csrf);
    const current = devices.find((d) => d.current)!.id;
    await mutate('delete', `/v1/auth/sessions/${current}`).expect(400);
    await mutate('delete', `/v1/auth/sessions/${randomUUID()}`).expect(404);
    await mutate('delete', `/v1/auth/sessions/${first.id}`).expect(200);
    expect(await list()).toHaveLength(1);

    await app.get(CookieSessionService).createSession({
      authUserId: user.id,
      activeTenantId: user.id,
      userAgent: chrome,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const others = await mutate(
      'post',
      '/v1/auth/sessions/revoke-others',
    ).expect(200);
    expect((others.body as { data: unknown }).data).toEqual({ revoked: 1 });
    expect(await list()).toHaveLength(1);
  });

  it('keeps at most 10 browser sessions, records the last use and leaves "ver como o cliente" out of the list', async () => {
    const sessions = app.get(CookieSessionService);
    const user = await db.getRepository(AuthUserOrmEntity).save({
      id: randomUUID(),
      email: `cap-${randomUUID()}@example.com`,
      name: 'Cap',
    });
    const open = (n: number) =>
      sessions.createSession({
        authUserId: user.id,
        activeTenantId: null,
        userAgent: `agent-${n}`,
        expiresAt: new Date(Date.now() + 3_600_000),
      });
    const first = await open(0);
    for (let n = 1; n <= 10; n++) await open(n);
    const list = await sessions.listDevices(user.id, null);
    expect(list).toHaveLength(10);
    expect(list.map((d) => d.id)).not.toContain(first.session.id);
    expect(await sessions.validateSession(first.sessionToken)).toBeNull();

    await db.query(
      `UPDATE "${schema}".auth_sessions SET last_seen_at = now() - interval '1 hour' WHERE id = $1`,
      [list[0].id],
    );
    const latest = await open(11);
    await db.query(
      `UPDATE "${schema}".auth_sessions SET last_seen_at = now() - interval '1 hour' WHERE id = $1`,
      [latest.session.id],
    );
    await sessions.validateSession(latest.sessionToken);
    const [row] = await db.query<Array<{ last_seen_at: Date }>>(
      `SELECT last_seen_at FROM "${schema}".auth_sessions WHERE id = $1`,
      [latest.session.id],
    );
    expect(Date.now() - row.last_seen_at.getTime()).toBeLessThan(60_000);

    await sessions.createImpersonationSession({
      authUserId: user.id,
      activeTenantId: user.id,
      impersonatorUserId: randomUUID(),
      reason: 'suporte',
      expiresAt: new Date(Date.now() + 1_800_000),
    });
    expect(await sessions.listDevices(user.id, null)).toHaveLength(10);
  });
});
