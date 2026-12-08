import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import { TypeOrmTransactionContext } from '@/infra/persistence/typeorm/typeorm-transaction-context';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import { totpCode, totpStep } from '../domain/totp';
import { TwoFactorService } from '../application/two-factor.service';
import { TypeOrmTwoFactorRepository } from './typeorm-two-factor.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('Postgres integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `twofactor_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const userId = randomUUID();

describePostgres('two-step verification (Postgres, runtime role)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repository: TypeOrmTwoFactorRepository;
  let service: TwoFactorService;
  const table = (name: string) => `"${schema}"."${name}"`;

  beforeAll(async () => {
    admin = new DataSource(
      createTypeOrmOptions({ url: url!, schema, ssl: false, logging: false }),
    );
    await admin.initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.runMigrations();
    await admin.query(
      `INSERT INTO ${table('auth_users')} (id,email,name,email_verified_at) VALUES ($1,'ana@example.invalid','Ana',now())`,
      [userId],
    );
    const password = randomBytes(24).toString('hex');
    await admin.query(
      `CREATE ROLE "${role}" LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOINHERIT`,
    );
    const [owner]: Array<{ role: string }> = await admin.query(
      'SELECT current_user AS role',
    );
    execFileSync(
      'psql',
      [
        url!,
        '-w',
        '-v',
        `runtime_role=${role}`,
        '-v',
        `migration_role=${owner.role}`,
        '-v',
        `app_schema=${schema}`,
        '-f',
        resolve(process.cwd(), 'scripts/provision-runtime-role.sql'),
      ],
      { stdio: 'pipe' },
    );
    const runtimeUrl = new URL(url!);
    runtimeUrl.username = role;
    runtimeUrl.password = password;
    const options = createTypeOrmOptions({
      url: runtimeUrl.toString(),
      schema,
      ssl: false,
      logging: false,
    });
    runtime = new DataSource({
      ...options,
      extra: { ...options.extra, max: 1 },
    });
    await runtime.initialize();
    installRlsConnectionScope(runtime);
    await new RlsConnectionScopeService(runtime).onModuleInit();
    repository = new TypeOrmTwoFactorRepository(
      new TypeOrmRepositoryHelper(runtime, new TypeOrmTransactionContext()),
    );
    const secretsEncryptionKey = randomBytes(32).toString('base64');
    const cipher = new SecretsCipherService({
      getOrThrow: () => ({ secretsEncryptionKey }),
    } as unknown as ConfigService);
    service = new TwoFactorService(
      repository,
      cipher,
      { resolve: async () => ({ isAdmin: false, email: null }) } as never,
      {
        findById: async () => ({ id: userId, email: 'ana@example.invalid' }),
      } as never,
      new ConfigService({}),
    );
  }, 60000);

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('turns on, signs in with a code and a recovery code, and turns off, with the runtime role', async () => {
    const now = new Date('2026-12-08T12:00:00Z');
    const { secret } = await service.startSetup(userId);
    const codes = await service.enable(
      userId,
      totpCode(secret, totpStep(now)),
      now,
    );

    const [row]: Array<{
      secret_encrypted: string;
      pending_secret_encrypted: string | null;
      last_used_step: string;
      recovery_code_hashes: string[];
    }> = await admin.query(
      `SELECT * FROM ${table('auth_user_two_factor')} WHERE auth_user_id = $1`,
      [userId],
    );
    expect(row.secret_encrypted).not.toContain(secret);
    expect(row.pending_secret_encrypted).toBeNull();
    expect(Number(row.last_used_step)).toBe(totpStep(now));
    expect(row.recovery_code_hashes).toHaveLength(10);

    const later = new Date(now.getTime() + 60_000);
    const pending = (await service.beginLogin({
      authUserId: userId,
      isNewUser: false,
      userAgent: 'magic-link',
      next: '/app',
      now: later,
    }))!;
    const [challenge]: Array<{ token_hash: string }> = await admin.query(
      `SELECT token_hash FROM ${table('auth_two_factor_challenges')}`,
    );
    expect(challenge.token_hash).not.toBe(pending.token);
    await expect(
      service.completeLogin(pending.token, '000000', later),
    ).rejects.toMatchObject({ response: { code: 'TWO_FACTOR_CODE_INVALID' } });
    const done = await service.completeLogin(
      pending.token,
      totpCode(secret, totpStep(later)),
      later,
    );
    expect(done).toMatchObject({ authUserId: userId, next: '/app' });
    const [used]: Array<{ attempts: number; consumed_at: Date | null }> =
      await admin.query(
        `SELECT attempts, consumed_at FROM ${table('auth_two_factor_challenges')}`,
      );
    expect(used.attempts).toBe(2);
    expect(used.consumed_at).not.toBeNull();

    // A recovery code is removed from the jsonb list and cannot be used twice.
    await expect(repository.useRecoveryCode(userId, 'nope')).resolves.toBe(
      false,
    );
    await service.regenerateRecoveryCodes(userId, codes[0], later);
    expect((await service.status(userId)).recoveryCodesLeft).toBe(10);
    const fresh = await service.regenerateRecoveryCodes(
      userId,
      totpCode(secret, totpStep(later) + 1),
      later,
    );
    await service.disable(userId, fresh[5], later);
    expect(
      await admin.query(
        `SELECT 1 FROM ${table('auth_user_two_factor')} WHERE auth_user_id = $1`,
        [userId],
      ),
    ).toHaveLength(0);
  });

  it('moves the last used step only from the value it read (two tabs, one code)', async () => {
    await repository.enable(userId, 'enc', 100, [], new Date());
    await expect(repository.useStep(userId, 100, 101)).resolves.toBe(true);
    await expect(repository.useStep(userId, 100, 102)).resolves.toBe(false);
    await expect(repository.useStep(userId, 101, 102)).resolves.toBe(true);
    await repository.remove(userId);
  });

  it('removes the authenticator with the user (ON DELETE CASCADE)', async () => {
    const other = randomUUID();
    await admin.query(
      `INSERT INTO ${table('auth_users')} (id,email,name) VALUES ($1,'x@example.invalid','X')`,
      [other],
    );
    await repository.enable(other, 'enc', 1, ['h'], new Date());
    await admin.query(`DELETE FROM ${table('auth_users')} WHERE id = $1`, [
      other,
    ]);
    await expect(repository.find(other)).resolves.toBeNull();
  });
});
