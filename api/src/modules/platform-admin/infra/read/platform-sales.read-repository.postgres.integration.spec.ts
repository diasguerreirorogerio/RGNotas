import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { PlatformReadSession } from '../platform-read-session';
import { PlatformSalesReadRepository } from './platform-sales.read-repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('Sales integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `psales_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;

describePostgres('PlatformSalesReadRepository (PostgreSQL)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: PlatformSalesReadRepository;
  const table = (name: string) => `"${schema}"."${name}"`;
  const tenant = randomUUID();
  const coupon = randomUUID();

  async function payment(p: {
    kind?: string;
    plan?: string | null;
    cycle?: string | null;
    units?: number | null;
    cents: number;
    provider: string;
    status?: string;
    paidAt: string | null;
    coupon?: string | null;
    discount?: number | null;
  }) {
    await admin.query(
      `INSERT INTO ${table('payment_intents')} (id,tenant_id,kind,plan_slug,cycle,units,amount_cents,provider,provider_ref,status,paid_at,coupon_id,discount_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        randomUUID(),
        tenant,
        p.kind ?? 'plan',
        p.plan ?? null,
        p.cycle ?? null,
        p.units ?? null,
        p.cents,
        p.provider,
        randomUUID(),
        p.status ?? 'paid',
        p.paidAt,
        p.coupon ?? null,
        p.discount ?? null,
      ],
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
    repo = new PlatformSalesReadRepository(
      new PlatformReadSession(runtime),
      runtime,
    );
    await admin.query(
      `INSERT INTO ${table('auth_users')} (id,email,name) VALUES ($1,'dono@x.com','n')`,
      [tenant],
    );
    await admin.query(`INSERT INTO ${table('tenants')} (id) VALUES ($1)`, [
      tenant,
    ]);
    await admin.query(
      `INSERT INTO ${table('tenant_memberships')} (auth_user_id,tenant_id,role) VALUES ($1,$1,'admin')`,
      [tenant],
    );
    await admin.query(
      `INSERT INTO ${table('coupons')} (id,code,percent_off) VALUES ($1,'BEMVINDO',10)`,
      [coupon],
    );
    // 2026-12-01 00:30 in São Paulo is still December 1st there (03:30Z).
    await payment({
      plan: 'solo',
      cycle: 'monthly',
      cents: 4900,
      provider: 'efi',
      paidAt: '2026-12-01T03:30:00Z',
    });
    await payment({
      plan: 'solo',
      cycle: 'annual',
      cents: 44100,
      provider: 'woovi',
      paidAt: '2026-12-02T15:00:00Z',
      coupon,
      discount: 4900,
    });
    await payment({
      kind: 'avulso',
      units: 10,
      cents: 2000,
      provider: 'stripe',
      paidAt: '2026-12-02T16:00:00Z',
    });
    await payment({
      plan: 'solo',
      cycle: 'monthly',
      cents: 4900,
      provider: 'stripe',
      status: 'refunded',
      paidAt: '2026-12-03T12:00:00Z',
    });
    // Outside the period, or not a sale.
    await payment({
      plan: 'solo',
      cycle: 'monthly',
      cents: 4900,
      provider: 'efi',
      paidAt: '2026-12-01T02:30:00Z',
    });
    await payment({
      plan: 'solo',
      cycle: 'monthly',
      cents: 4900,
      provider: 'efi',
      status: 'pending',
      paidAt: null,
    });
    await payment({
      plan: 'solo',
      cycle: 'monthly',
      cents: 4900,
      provider: 'efi',
      status: 'expired',
      paidAt: '2026-12-02T12:00:00Z',
    });
  }, 120000);

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  const range = { from: '2026-12-01', to: '2026-12-31', group: 'day' as const };

  it('sums the sales of the period in Brasília time, by day, plan, provider and coupon', async () => {
    const report = await repo.snapshot(range);
    expect(report.totals).toEqual({
      count: 4,
      amountCents: 4900 + 44100 + 2000 + 4900,
      discountCents: 4900,
      reversedCount: 1,
      reversedCents: 4900,
      accounts: 1,
    });
    expect(report.series).toEqual([
      { period: '2026-12-01', count: 1, amountCents: 4900 },
      { period: '2026-12-02', count: 2, amountCents: 46100 },
      { period: '2026-12-03', count: 1, amountCents: 4900 },
    ]);
    expect(report.byProvider).toEqual([
      { provider: 'woovi', count: 1, amountCents: 44100 },
      { provider: 'stripe', count: 2, amountCents: 6900 },
      { provider: 'efi', count: 1, amountCents: 4900 },
    ]);
    expect(report.byPlan).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'plan',
          planSlug: 'solo',
          cycle: 'annual',
          count: 1,
          amountCents: 44100,
        }),
        expect.objectContaining({
          kind: 'plan',
          planSlug: 'solo',
          cycle: 'monthly',
          count: 2,
          amountCents: 9800,
        }),
        expect.objectContaining({
          kind: 'avulso',
          planSlug: null,
          units: 10,
          amountCents: 2000,
        }),
      ]),
    );
    expect(report.byCoupon).toEqual([
      { code: 'BEMVINDO', count: 1, amountCents: 44100, discountCents: 4900 },
    ]);
  });

  it('groups by month', async () => {
    const report = await repo.snapshot({
      from: '2026-11-01',
      to: '2026-12-31',
      group: 'month',
    });
    expect(report.series).toEqual([
      { period: '2026-11', count: 1, amountCents: 4900 },
      { period: '2026-12', count: 4, amountCents: 55900 },
    ]);
  });

  it('lists each sale for the CSV, newest first, with the owner e-mail and the coupon', async () => {
    const rows = await repo.list(range);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      provider: 'stripe',
      status: 'refunded',
      email: 'dono@x.com',
    });
    expect(rows.find((r) => r.coupon === 'BEMVINDO')).toMatchObject({
      amountCents: 44100,
      discountCents: 4900,
      cycle: 'annual',
    });
  });
});
