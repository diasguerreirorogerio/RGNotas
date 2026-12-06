import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { PlatformReadSession } from '../platform-read-session';
import { PlatformBillingHealthReadRepository } from './platform-billing-health.read-repository';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('Billing health integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `pbh_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const now = new Date('2026-11-23T12:00:00.000Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describePostgres('PlatformBillingHealthReadRepository (PostgreSQL)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: PlatformBillingHealthReadRepository;
  const table = (name: string) => `"${schema}"."${name}"`;

  const tenantA = randomUUID(); // grant ending in 3 days, owner known
  const tenantB = randomUUID(); // grant ended 2 days ago, no admin
  const tenantC = randomUUID(); // grant ending in 20 days: out of the window
  const ownerA = randomUUID();

  async function event(receivedAt: Date) {
    await admin.query(
      `INSERT INTO ${table('webhook_events')} (id,provider,provider_event_id,event_type,payload_sha256,status,available_at,received_at)
       VALUES ($1,'stripe',$2,'invoice.paid',$3,'processed',$4,$4)`,
      [randomUUID(), randomUUID(), 'a'.repeat(64), receivedAt],
    );
  }
  async function pix(
    tenantId: string,
    status: string,
    expiresAt: Date,
    paidAt: Date | null = null,
  ) {
    await admin.query(
      `INSERT INTO ${table('payment_intents')} (id,tenant_id,kind,amount_cents,provider,provider_ref,status,expires_at,paid_at)
       VALUES ($1,$2,'credits',2500,'woovi',$3,$4,$5,$6)`,
      [randomUUID(), tenantId, randomUUID(), status, expiresAt, paidAt],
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
    repo = new PlatformBillingHealthReadRepository(
      new PlatformReadSession(runtime),
      runtime,
    );

    const solo = randomUUID();
    await admin.query(
      `INSERT INTO ${table('plans')} (id,name,slug) VALUES ($1,'Solo','solo')`,
      [solo],
    );
    await admin.query(
      `INSERT INTO ${table('tenants')} (id,plan_id) VALUES ($1,$4),($2,$4),($3,$4)`,
      [tenantA, tenantB, tenantC, solo],
    );
    await admin.query(
      `INSERT INTO ${table('auth_users')} (id,email,name) VALUES ($1,'dono@a.test','U')`,
      [ownerA],
    );
    await admin.query(
      `INSERT INTO ${table('tenant_memberships')} (auth_user_id,tenant_id,role) VALUES ($1,$2,'admin')`,
      [ownerA, tenantA],
    );
    for (const [tenant, until] of [
      [tenantA, new Date(now.getTime() + 3 * DAY)],
      [tenantB, ago(2 * DAY)],
      // Far from both the fixed `now` and the real clock (the daily notice reads the real one).
      [tenantC, new Date(Math.max(now.getTime(), Date.now()) + 20 * DAY)],
    ] as const)
      await admin.query(
        `INSERT INTO ${table('tenant_billing')} (tenant_id,complimentary_since,complimentary_until) VALUES ($1,$2,$3)`,
        [tenant, ago(30 * DAY), until],
      );
    await admin.query(
      `UPDATE ${table('tenant_billing')} SET stripe_status = 'past_due' WHERE tenant_id = $1`,
      [tenantC],
    );
    await event(ago(2 * HOUR));
    await event(ago(3 * DAY));
    await pix(tenantA, 'paid', ago(10 * HOUR), ago(10 * HOUR));
    await pix(tenantA, 'pending', ago(2 * HOUR)); // stuck: expired 2 h ago
    await pix(tenantA, 'pending', ago(10 * MIN)); // not yet
  }, 180000);

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('says when payment notices last arrived and lists stuck Pix charges', async () => {
    const health = await repo.snapshot(now);
    expect(health.stripe).toEqual({
      lastEventAt: ago(2 * HOUR).toISOString(),
      events24h: 1,
    });
    expect(health.woovi.lastPaidAt).toBe(ago(10 * HOUR).toISOString());
    expect(health.woovi.paid24h).toBe(1);
    expect(health.woovi.stuckCharges).toEqual([
      {
        tenantId: tenantA,
        userId: ownerA,
        email: 'dono@a.test',
        amountCents: 2500,
        expiresAt: ago(2 * HOUR).toISOString(),
      },
    ]);
    expect(health.pastDueSubscriptions).toBe(1);
  });

  it('lists the grants that end within 7 days or ended in the last 7', async () => {
    const { endingGrants } = await repo.snapshot(now);
    expect(endingGrants).toEqual([
      {
        tenantId: tenantB,
        userId: tenantB,
        email: null,
        plan: 'solo',
        until: ago(2 * DAY).toISOString(),
        ended: true,
      },
      {
        tenantId: tenantA,
        userId: ownerA,
        email: 'dono@a.test',
        plan: 'solo',
        until: new Date(now.getTime() + 3 * DAY).toISOString(),
        ended: false,
      },
    ]);
  });

  it('the daily notice finds only the grants ending within 7 days from today', async () => {
    const soon = randomUUID();
    await admin.query(`INSERT INTO ${table('tenants')} (id) VALUES ($1)`, [
      soon,
    ]);
    await admin.query(
      `INSERT INTO ${table('tenant_billing')} (tenant_id,complimentary_since,complimentary_until) VALUES ($1,now() - interval '10 days',now() + interval '3 days')`,
      [soon],
    );
    const found = await new TenantWorkDiscovery(runtime).discover(
      'plan-grant-ending',
      '00000000-0000-0000-0000-000000000000',
    );
    expect(found).toEqual([soon]);
  });

  it('the renewal invoices find the paid plans due soon or inside the grace', async () => {
    const [soon, late, far, unpaid] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ].sort();
    for (const id of [soon, late, far, unpaid])
      await admin.query(`INSERT INTO ${table('tenants')} (id) VALUES ($1)`, [
        id,
      ]);
    const rows: Array<[string, string | null, string]> = [
      [soon, 'active', "now() + interval '5 days'"],
      [late, 'past_due', "now() - interval '3 days'"],
      [far, 'active', "now() + interval '90 days'"],
      [unpaid, null, "now() + interval '5 days'"],
    ];
    for (const [id, status, until] of rows)
      await admin.query(
        `INSERT INTO ${table('tenant_billing')} (tenant_id,stripe_status,paid_until) VALUES ($1,$2,${until})`,
        [id, status],
      );
    const found = await new TenantWorkDiscovery(runtime).discover(
      'renewal-notices',
      '00000000-0000-0000-0000-000000000000',
    );
    expect(found).toEqual(expect.arrayContaining([soon, late]));
    expect(found).not.toContain(far);
    expect(found).not.toContain(unpaid);
  });
});
