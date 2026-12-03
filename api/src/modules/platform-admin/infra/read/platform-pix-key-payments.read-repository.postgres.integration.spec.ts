import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { PlatformReadSession } from '../platform-read-session';
import { PlatformPixKeyPaymentsReadRepository } from './platform-pix-key-payments.read-repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error(
    'Pix key payments integration requires a local _test database',
  );
const describePostgres = url ? describe : describe.skip;
const schema = `ppk_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const now = new Date('2026-11-23T12:00:00.000Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describePostgres('PlatformPixKeyPaymentsReadRepository (PostgreSQL)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: PlatformPixKeyPaymentsReadRepository;
  const table = (name: string) => `"${schema}"."${name}"`;
  const tenantA = randomUUID();
  const ownerA = randomUUID();
  const ids: Record<string, string> = {};

  async function pay(
    name: string,
    provider: string,
    status: string,
    createdAt: Date,
  ) {
    ids[name] = randomUUID();
    await admin.query(
      `INSERT INTO ${table('payment_intents')} (id,tenant_id,kind,units,amount_cents,provider,provider_ref,status,expires_at,created_at)
       VALUES ($1,$2,'avulso',10,989,$3,$4,$5,$6,$6)`,
      [ids[name], tenantA, provider, `TX${name}`, status, createdAt],
    );
  }

  beforeAll(async () => {
    admin = new DataSource(
      createTypeOrmOptions({ url: url!, schema, ssl: false, logging: false }),
    );
    await admin.initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.runMigrations();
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
    repo = new PlatformPixKeyPaymentsReadRepository(
      new PlatformReadSession(runtime),
      runtime,
    );
    await admin.query(`INSERT INTO ${table('tenants')} (id) VALUES ($1)`, [
      tenantA,
    ]);
    await admin.query(
      `INSERT INTO ${table('auth_users')} (id,email,name) VALUES ($1,'dono@a.test','U')`,
      [ownerA],
    );
    await admin.query(
      `INSERT INTO ${table('tenant_memberships')} (auth_user_id,tenant_id,role) VALUES ($1,$2,'admin')`,
      [ownerA, tenantA],
    );
    await pay('waiting', 'pix_key', 'pending', ago(2 * DAY));
    await pay('oldWaiting', 'pix_key', 'pending', ago(60 * DAY));
    await pay('paidRecent', 'pix_key', 'paid', ago(1 * HOUR));
    await pay('paidOld', 'pix_key', 'paid', ago(10 * DAY));
    await pay('woovi', 'woovi', 'pending', ago(1 * HOUR));
  }, 180000);

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('lists waiting static Pix first, then the last week, with the owner e-mail', async () => {
    const list = await repo.list(now);
    expect(list.map((p) => p.id)).toEqual([ids.waiting, ids.paidRecent]);
    expect(list[0]).toEqual({
      id: ids.waiting,
      tenantId: tenantA,
      userId: ownerA,
      email: 'dono@a.test',
      kind: 'avulso',
      planSlug: null,
      cycle: null,
      units: 10,
      amountCents: 989,
      txid: 'TXwaiting',
      status: 'pending',
      createdAt: ago(2 * DAY).toISOString(),
      expiresAt: ago(2 * DAY).toISOString(),
      paidAt: null,
    });
  });
});
