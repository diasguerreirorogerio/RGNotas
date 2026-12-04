import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { PlatformReadSession } from '../platform-read-session';
import { PlatformBusinessReadRepository } from './platform-business.read-repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('Business integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `pbiz_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;

// "now" = 2026-11-23 15:00Z (12:00 in São Paulo).
const NOW = new Date('2026-11-23T15:00:00Z');

describePostgres('PlatformBusinessReadRepository (PostgreSQL)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: PlatformBusinessReadRepository;
  const table = (name: string) => `"${schema}"."${name}"`;
  const ids = {
    u1: randomUUID(),
    u2: randomUUID(),
    u3: randomUUID(),
    u4: randomUUID(),
    u5: randomUUID(),
  };

  async function account(
    id: string,
    createdAt: string,
    planSlug: string,
    billing: Record<string, unknown>,
  ) {
    await admin.query(
      `INSERT INTO ${table('auth_users')} (id,email,name,created_at) VALUES ($1,$2,'n',$3)`,
      [id, `${id}@x.com`, createdAt],
    );
    await admin.query(
      `INSERT INTO ${table('tenants')} (id,plan_id) VALUES ($1,(SELECT id FROM ${table('plans')} WHERE slug = $2))`,
      [id, planSlug],
    );
    await admin.query(
      `INSERT INTO ${table('tenant_memberships')} (auth_user_id,tenant_id,role) VALUES ($1,$1,'admin')`,
      [id],
    );
    const cols = Object.keys(billing);
    await admin.query(
      `INSERT INTO ${table('tenant_billing')} (tenant_id,${cols.join(',')}) VALUES ($1,${cols.map((_, i) => `$${i + 2}`).join(',')})`,
      [id, ...Object.values(billing)],
    );
  }

  async function payment(
    tenantId: string,
    kind: string,
    cents: number,
    paidAt: string,
    cycle: string | null = null,
  ) {
    await admin.query(
      `INSERT INTO ${table('payment_intents')} (id,tenant_id,kind,cycle,amount_cents,provider,provider_ref,status,paid_at)
       VALUES ($1,$2,$3,$4,$5,'woovi',$6,'paid',$7)`,
      [randomUUID(), tenantId, kind, cycle, cents, randomUUID(), paidAt],
    );
  }

  async function company(tenantId: string) {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO ${table('nfse_companies')} (id,tenant_id,legal_name,tax_id,environment) VALUES ($1,$2,'Fixture',$3,'live')`,
      [id, tenantId, String(Math.random()).slice(2, 16)],
    );
    return id;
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
    repo = new PlatformBusinessReadRepository(
      new PlatformReadSession(runtime),
      runtime,
    );

    const [paid]: Array<{ slug: string }> = await admin.query(
      `SELECT slug FROM ${table('plans')} WHERE slug <> 'free' ORDER BY slug LIMIT 1`,
    );

    // u1: monthly and paying, went all the way (company, certificate, invoice).
    await account(ids.u1, '2026-11-01T12:00:00Z', paid.slug, {
      paid_until: '2026-12-20T00:00:00Z',
    });
    await payment(ids.u1, 'plan', 7700, '2026-10-20T12:00:00Z', 'monthly');
    await payment(ids.u1, 'plan', 9900, '2026-11-20T12:00:00Z', 'monthly');
    const c1 = await company(ids.u1);
    await admin.query(
      `INSERT INTO ${table('nfse_certificates')} (company_id,serial_number,issuer,subject,fingerprint,valid_from,valid_until,status,encrypted_blob,encrypted_dek,dek_iv)
       VALUES ($1,'s','i','sub',$2,'2026-01-01','2027-01-01','active','\\x00','\\x00','\\x00')`,
      [c1, randomUUID()],
    );
    await admin.query(
      `INSERT INTO ${table('nfse_invoices')} (id,company_id,tenant_id,status,customer_snapshot,service_snapshot,tax_snapshot,amount,competence_date,environment,authorized_at)
       VALUES ($1,$2,$3,'authorized','{}','{}','{}',10,'2026-11-01','live','2026-11-21T12:00:00Z')`,
      [randomUUID(), c1, ids.u1],
    );
    // u2: annual (counts 1/12), cancelling at the end of the period; company only.
    await account(ids.u2, '2026-10-15T12:00:00Z', paid.slug, {
      paid_until: '2027-10-15T00:00:00Z',
      cancel_at_period_end: true,
    });
    await payment(ids.u2, 'plan', 120000, '2026-10-15T12:00:00Z', 'annual');
    await company(ids.u2);
    // u3: complimentary plan: never paying.
    await account(ids.u3, '2026-11-10T12:00:00Z', paid.slug, {
      paid_until: '2026-12-30T00:00:00Z',
      complimentary_since: '2026-11-10T00:00:00Z',
    });
    // u4: old signup whose paid period ended this month without a renewal.
    await account(ids.u4, '2026-06-01T12:00:00Z', paid.slug, {
      paid_until: '2026-11-05T00:00:00Z',
    });
    await payment(ids.u4, 'plan', 9900, '2026-10-05T12:00:00Z', 'monthly');
    // 23:00 of Oct 31 in São Paulo: October, not November.
    await payment(ids.u4, 'avulso', 1000, '2026-11-01T02:00:00Z');
    // u5: paying without a recorded payment: the locked price counts.
    await account(ids.u5, '2026-11-20T12:00:00Z', paid.slug, {
      paid_until: '2026-12-01T00:00:00Z',
      locked_monthly_cents: 4900,
    });

    const welcome = randomUUID();
    const old = randomUUID();
    await admin.query(
      `INSERT INTO ${table('coupons')} (id,code,percent_off) VALUES ($1,'WELCOME',10),($2,'OLD',5)`,
      [welcome, old],
    );
    await admin.query(
      `INSERT INTO ${table('coupon_redemptions')} (id,coupon_id,tenant_id,discount_cents,created_at)
       VALUES ($1,$2,$3,500,'2026-11-20T12:00:00Z'),($4,$2,$5,1000,'2026-11-01T12:00:00Z'),($6,$7,$8,300,'2026-09-01T12:00:00Z')`,
      [
        randomUUID(),
        welcome,
        ids.u1,
        randomUUID(),
        ids.u2,
        randomUUID(),
        old,
        ids.u4,
      ],
    );
  }, 180000);

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('MRR: mensal pelo último pagamento, anual dividido por 12, preço travado sem pagamento; cortesia fica de fora', async () => {
    const { subscriptions } = await repo.snapshot(NOW);
    expect(subscriptions).toEqual({
      mrrCents: 9900 + 10000 + 4900,
      paying: 3,
      averageTicketCents: Math.round(24800 / 3),
      lapsedThisMonth: 1,
      cancellingAtPeriodEnd: 1,
    });
  });

  it('funil: cadastros dos últimos 90 dias e até onde chegaram', async () => {
    const { funnel } = await repo.snapshot(NOW);
    expect(funnel).toEqual({
      days: 90,
      signups: 4,
      withCompany: 2,
      withCertificate: 1,
      withInvoice: 1,
      paid: 2,
    });
  });

  it('cupons dos últimos 30 dias, com os mais usados', async () => {
    const { coupons } = await repo.snapshot(NOW);
    expect(coupons).toEqual({
      days: 30,
      redemptions: 2,
      discountCents: 1500,
      top: [{ code: 'WELCOME', redemptions: 2, discountCents: 1500 }],
    });
  });

  it('12 meses no fuso de São Paulo, do mais antigo ao atual', async () => {
    const { months } = await repo.snapshot(NOW);
    expect(months).toHaveLength(12);
    expect(months[0].month).toBe('2025-12');
    expect(months[11]).toEqual({
      month: '2026-11',
      signups: 3,
      revenueCents: 9900,
      liveInvoices: 1,
    });
    expect(months[10]).toEqual({
      month: '2026-10',
      signups: 1,
      revenueCents: 7700 + 120000 + 9900 + 1000,
      liveInvoices: 0,
    });
  });

  it('sem nenhum pagante, o ticket médio é nulo', async () => {
    const { subscriptions } = await repo.snapshot(
      new Date('2030-01-01T00:00:00Z'),
    );
    expect(subscriptions.paying).toBe(0);
    expect(subscriptions.averageTicketCents).toBeNull();
  });
});
