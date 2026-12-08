import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { PlatformReadSession } from '../platform-read-session';
import { PlatformNonpaymentReadRepository } from './platform-nonpayment.read-repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('Nonpayment integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `pnp_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const now = new Date('2026-11-23T12:00:00.000Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describePostgres('PlatformNonpaymentReadRepository (PostgreSQL)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: PlatformNonpaymentReadRepository;
  const table = (name: string) => `"${schema}"."${name}"`;

  const late = randomUUID(); // unpaid for 10 days, owner known, hold given
  const older = randomUUID(); // unpaid for 30 days, no admin
  const suspended = randomUUID(); // suspended for nonpayment
  const paid = randomUUID(); // paid until next week
  const cancelled = randomUUID(); // set to end: owes nothing
  const granted = randomUUID(); // plan given by the platform admin
  const free = randomUUID(); // free plan
  const ancient = randomUUID(); // unpaid for a year: left out
  const byAdmin = randomUUID(); // suspended by the platform admin, plan paid
  const deleted = randomUUID(); // deleted account
  const ownerId = randomUUID();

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
    repo = new PlatformNonpaymentReadRepository(
      new PlatformReadSession(runtime),
      runtime,
    );

    const solo = randomUUID();
    const freePlan = randomUUID();
    await admin.query(
      `INSERT INTO ${table('plans')} (id,name,slug) VALUES ($1,'Solo','solo'),($2,'Free','free')`,
      [solo, freePlan],
    );
    const all = [
      late,
      older,
      suspended,
      paid,
      cancelled,
      granted,
      ancient,
      byAdmin,
      deleted,
    ];
    for (const id of all)
      await admin.query(
        `INSERT INTO ${table('tenants')} (id,plan_id) VALUES ($1,$2)`,
        [id, solo],
      );
    await admin.query(
      `INSERT INTO ${table('tenants')} (id,plan_id) VALUES ($1,$2)`,
      [free, freePlan],
    );
    await admin.query(
      `UPDATE ${table('tenants')} SET suspended_at = $2, suspension_kind = 'nonpayment' WHERE id = $1`,
      [suspended, ago(DAY)],
    );
    await admin.query(
      `UPDATE ${table('tenants')} SET suspended_at = $2, suspension_kind = 'admin' WHERE id = $1`,
      [byAdmin, ago(DAY)],
    );
    await admin.query(
      `UPDATE ${table('tenants')} SET deleted_at = $2 WHERE id = $1`,
      [deleted, ago(DAY)],
    );
    await admin.query(
      `INSERT INTO ${table('auth_users')} (id,email,name) VALUES ($1,'dono@late.test','U')`,
      [ownerId],
    );
    await admin.query(
      `INSERT INTO ${table('tenant_memberships')} (auth_user_id,tenant_id,role) VALUES ($1,$2,'admin')`,
      [ownerId, late],
    );
    const bill = async (
      tenantId: string,
      paidUntil: Date,
      extra: { status?: string; cancel?: boolean; grant?: boolean } = {},
    ): Promise<void> => {
      await admin.query(
        `INSERT INTO ${table('tenant_billing')} (tenant_id,stripe_status,paid_until,cancel_at_period_end,complimentary_since)
         VALUES ($1,$2,$3,$4,$5)`,
        [
          tenantId,
          extra.status ?? 'active',
          paidUntil,
          extra.cancel ?? false,
          extra.grant ? ago(DAY) : null,
        ],
      );
    };
    await bill(late, ago(10 * DAY));
    await bill(older, ago(30 * DAY), { status: 'past_due' });
    await bill(suspended, ago(40 * DAY));
    await bill(paid, new Date(now.getTime() + 7 * DAY));
    await bill(cancelled, ago(10 * DAY), { cancel: true });
    await bill(granted, ago(10 * DAY), { grant: true });
    await bill(free, ago(10 * DAY));
    await bill(ancient, ago(365 * DAY));
    await bill(byAdmin, new Date(now.getTime() + 7 * DAY));
    await bill(deleted, ago(10 * DAY));
    await admin.query(
      `UPDATE ${table('tenant_billing')} SET nonpayment_hold_until = '2026-12-05' WHERE tenant_id = $1`,
      [late],
    );
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('lists the unpaid plans and the accounts suspended for nonpayment, oldest bill first', async () => {
    const { rows, truncated } = await repo.list(now);
    expect(truncated).toBe(false);
    expect(rows.map((r) => r.tenantId)).toEqual([suspended, older, late]);
    expect(rows[2]).toEqual({
      tenantId: late,
      userId: ownerId,
      email: 'dono@late.test',
      plan: 'solo',
      planName: 'Solo',
      paidUntil: ago(10 * DAY),
      holdUntil: '2026-12-05',
      suspendedAt: null,
      suspendedForNonpayment: false,
    });
    expect(rows[1]).toMatchObject({
      userId: older,
      email: null,
      holdUntil: null,
    });
    expect(rows[0]).toMatchObject({
      suspendedForNonpayment: true,
      suspendedAt: ago(DAY),
    });
  });
});
