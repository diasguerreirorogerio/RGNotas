import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { TenantOrmEntity } from '@/infra/persistence/typeorm/entities/tenant.orm-entity';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import { TenantSuspensionService } from './tenant-suspension.service';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error(
    'Tenant suspension integration requires a local _test database',
  );
const describePostgres = url ? describe : describe.skip;
const schema = `tsus_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;

describePostgres('Suspension for nonpayment (PostgreSQL)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let suspensions: TenantSuspensionService;
  let discovery: TenantWorkDiscovery;
  const table = (name: string) => `"${schema}"."${name}"`;
  const DAY = 86_400_000;
  // Past due 20 days ago; past due 200 days ago; still paid; set to end; admin-suspended.
  const [late, ancient, paid, ending, byAdmin, deleted] = Array.from(
    { length: 6 },
    () => randomUUID(),
  ).sort();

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
    suspensions = new TenantSuspensionService(
      runtime.getRepository(TenantOrmEntity),
    );
    discovery = new TenantWorkDiscovery(runtime);

    const q = (sql: string, params: unknown[] = []) => admin.query(sql, params);
    for (const id of [late, ancient, paid, ending, byAdmin, deleted])
      await q(`INSERT INTO ${table('tenants')} (id) VALUES ($1)`, [id]);
    const now = Date.now();
    const billing = async (id: string, paidUntilMs: number, ends = false) => {
      await q(
        `INSERT INTO ${table('tenant_billing')} (tenant_id,stripe_status,paid_until,cancel_at_period_end) VALUES ($1,'active',$2,$3)`,
        [id, new Date(paidUntilMs), ends],
      );
    };
    await billing(late, now - 20 * DAY);
    await billing(ancient, now - 200 * DAY);
    await billing(paid, now + 10 * DAY);
    await billing(ending, now - 20 * DAY, true);
    await billing(byAdmin, now - 20 * DAY);
    await q(
      `UPDATE ${table('tenants')} SET suspended_at = now(), suspended_reason = 'abuso', suspension_kind = 'admin' WHERE id = $1`,
      [byAdmin],
    );
    await q(
      `UPDATE ${table('tenants')} SET suspended_at = now(), deleted_at = now() WHERE id = $1`,
      [deleted],
    );
    await suspensions.refresh();
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('finds only the recent unpaid plans that are not set to end', async () => {
    const found: string[] = [];
    await discovery.visit('nonpayment', async (id) => {
      found.push(id);
    });
    expect(found.sort()).toEqual([late, byAdmin].sort());
  });

  it('suspends for nonpayment and lifts only that kind once paid', async () => {
    expect(suspensions.kindOf(byAdmin)).toBe('admin');
    await expect(
      suspensions.suspendForNonpayment(late, 'sem pagamento'),
    ).resolves.toBe(true);
    expect(suspensions.kindOf(late)).toBe('nonpayment');
    expect(suspensions.suspendedForNonpayment()).toEqual([late]);
    // An account already suspended (by the admin, or closed for good) keeps its suspension.
    await expect(
      suspensions.suspendForNonpayment(byAdmin, 'sem pagamento'),
    ).resolves.toBe(false);
    await expect(
      suspensions.suspendForNonpayment(deleted, 'sem pagamento'),
    ).resolves.toBe(false);
    await expect(suspensions.find(byAdmin)).resolves.toMatchObject({
      kind: 'admin',
      reason: 'abuso',
    });
    await expect(suspensions.reactivateAfterPayment(byAdmin)).resolves.toBe(
      false,
    );
    expect(suspensions.kindOf(byAdmin)).toBe('admin');
    await expect(suspensions.reactivateAfterPayment(late)).resolves.toBe(true);
    expect(suspensions.kindOf(late)).toBeNull();
  });

  it("the admin's suspension replaces a suspension for nonpayment", async () => {
    await suspensions.suspendForNonpayment(late, 'sem pagamento');
    await suspensions.suspend(late, 'fraude');
    expect(suspensions.kindOf(late)).toBe('admin');
    await expect(suspensions.reactivateAfterPayment(late)).resolves.toBe(false);
    await expect(suspensions.reactivate(late)).resolves.toBe(true);
    const [row] = await admin.query<Array<{ suspension_kind: string | null }>>(
      `SELECT suspension_kind FROM ${table('tenants')} WHERE id = $1`,
      [late],
    );
    expect(row.suspension_kind).toBeNull();
  });
});
