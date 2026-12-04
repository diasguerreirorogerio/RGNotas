import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import {
  ACCOUNT_DELETED_REASON,
  PlatformAccountDeletionRepository,
} from './platform-account-deletion.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error(
    'Account deletion integration requires a local _test database',
  );
const describePostgres = url ? describe : describe.skip;
const schema = `pdel_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;

describePostgres('PlatformAccountDeletionRepository (PostgreSQL)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: PlatformAccountDeletionRepository;
  const table = (name: string) => `"${schema}"."${name}"`;
  const user = randomUUID();
  const colleague = randomUUID();
  const other = randomUUID();
  let invoiceId: string;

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
    repo = new PlatformAccountDeletionRepository(runtime);

    const q = (sql: string, params: unknown[] = []) => admin.query(sql, params);
    for (const [id, email] of [
      [user, 'ana@example.com'],
      [colleague, 'bia@example.com'],
      [other, 'caio@example.com'],
    ])
      await q(
        `INSERT INTO ${table('auth_users')} (id,email,name,email_verified_at) VALUES ($1,$2,'Nome',now())`,
        [id, email],
      );
    await q(`INSERT INTO ${table('tenants')} (id) VALUES ($1),($2)`, [
      user,
      other,
    ]);
    await q(
      `INSERT INTO ${table('tenant_memberships')} (auth_user_id,tenant_id,role) VALUES ($1,$1,'admin'),($2,$1,'member'),($1,$3,'member'),($3,$3,'admin')`,
      [user, colleague, other],
    );
    await q(
      `INSERT INTO ${table('auth_identities')} (id,auth_user_id,provider,email) VALUES ($1,$2,'google','ana@example.com')`,
      [randomUUID(), user],
    );
    await q(
      `INSERT INTO ${table('auth_sessions')} (id,auth_user_id,kind,expires_at,active_tenant_id,session_token_hash) VALUES ($1,$2,'web',now() + interval '1 day',$2,md5(random()::text)),($3,$4,'web',now() + interval '1 day',$2,md5(random()::text)),($5,$7,'web',now() + interval '1 day',$6,md5(random()::text))`,
      [randomUUID(), user, randomUUID(), colleague, randomUUID(), other, other],
    );
    await q(
      `INSERT INTO ${table('tenant_billing')} (tenant_id,billing_email,billing_tax_id) VALUES ($1,'ana@example.com','12345678901')`,
      [user],
    );
    await q(
      `INSERT INTO ${table('api_keys')} (tenant_id,name,key_prefix,key_hash,scope) VALUES ($1,'erp','rk_live_x',$2,'full')`,
      [user, randomUUID()],
    );
    const company = randomUUID();
    await q(
      `INSERT INTO ${table('nfse_companies')} (id,tenant_id,legal_name,tax_id,environment) VALUES ($1,$2,'Ana ME','11222333000181','test')`,
      [company, user],
    );
    await q(
      `INSERT INTO ${table('nfse_certificates')} (company_id,serial_number,issuer,subject,fingerprint,valid_from,valid_until,status,encrypted_blob,encrypted_dek,dek_iv)
       VALUES ($1,'s','i','sub',$2,'2026-01-01','2027-01-01','active','\\x0102','\\x03','\\x04')`,
      [company, randomUUID()],
    );
    await q(
      `INSERT INTO ${table('customers')} (tenant_id,environment,tax_id,name,email) VALUES ($1,'test','52998224725','Tomador','t@x.com'),($2,'test','52998224725','De outro','o@x.com')`,
      [user, other],
    );
    invoiceId = randomUUID();
    await q(
      `INSERT INTO ${table('nfse_invoices')} (id,company_id,tenant_id,status,customer_snapshot,service_snapshot,tax_snapshot,amount,competence_date,environment)
       VALUES ($1,$2,$3,'authorized','{"name":"Tomador"}','{}','{}',10,'2026-11-01','test')`,
      [invoiceId, company, user],
    );
    const hook = randomUUID();
    await q(
      `INSERT INTO ${table('webhook_configs')} (id,tenant_id,url,events,secret) VALUES ($1,$2,'https://erp.example.com/hook','{invoice.authorized}','s3cr3t')`,
      [hook, user],
    );
    await q(
      `INSERT INTO ${table('webhook_deliveries')} (tenant_id,webhook_config_id,event_type,url) VALUES ($1,$2,'invoice.authorized','https://erp.example.com/hook')`,
      [user, hook],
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

  const one = async (sql: string, params: unknown[] = [user]) =>
    (await admin.query<Array<Record<string, unknown>>>(sql, params))[0];

  it('find: e-mail, own workspace and a renewing card subscription', async () => {
    await expect(repo.find(user)).resolves.toEqual({
      email: 'ana@example.com',
      deletedAt: null,
      ownTenant: { activeSubscription: false },
    });
    await expect(repo.find(randomUUID())).resolves.toBeNull();
    await expect(repo.isActiveMember(user, other)).resolves.toBe(true);
    await expect(repo.isActiveMember(colleague, other)).resolves.toBe(false);
  });

  it('erase: anonymizes the person, closes the own workspace for good and keeps the invoices', async () => {
    const result = await repo.erase(user, new Date('2026-12-04T12:00:00Z'));
    expect(result).toEqual({
      sessionsRevoked: 2,
      apiKeysDeleted: 1,
      mcpConnectionsRevoked: 0,
      certificatesErased: 1,
      customersDeleted: 1,
      memberships: 3,
    });

    expect(
      await one(
        `SELECT email, name, email_verified_at, deleted_at FROM ${table('auth_users')} WHERE id = $1`,
      ),
    ).toEqual({
      email: `excluido-${user}@excluido.invalid`,
      name: '',
      email_verified_at: null,
      deleted_at: new Date('2026-12-04T12:00:00Z'),
    });
    expect(
      await one(
        `SELECT count(*)::int AS n FROM ${table('auth_identities')} WHERE auth_user_id = $1`,
      ),
    ).toEqual({ n: 0 });
    // The colleague's session in the closed workspace ended; the other account's did not.
    expect(
      await one(
        `SELECT count(*)::int AS n FROM ${table('auth_sessions')} WHERE revoked_at IS NULL`,
        [],
      ),
    ).toEqual({ n: 1 });
    expect(
      await one(
        `SELECT suspended_reason, deleted_at IS NOT NULL AS deleted FROM ${table('tenants')} WHERE id = $1`,
      ),
    ).toEqual({
      suspended_reason: ACCOUNT_DELETED_REASON,
      deleted: true,
    });
    expect(
      await one(
        `SELECT count(*)::int AS n FROM ${table('tenant_memberships')} WHERE auth_user_id = $1`,
      ),
    ).toEqual({ n: 1 });
    expect(
      await one(
        `SELECT count(*)::int AS n FROM ${table('tenant_memberships')} WHERE tenant_id = $1 AND is_active`,
      ),
    ).toEqual({ n: 0 });
    expect(
      await one(
        `SELECT octet_length(encrypted_blob) AS blob, status FROM ${table('nfse_certificates')}`,
        [],
      ),
    ).toEqual({ blob: 0, status: 'revoked' });
    expect(
      await one(`SELECT count(*)::int AS n FROM ${table('customers')}`, []),
    ).toEqual({ n: 1 });
    expect(
      await one(
        `SELECT count(*)::int AS n FROM ${table('webhook_configs')}`,
        [],
      ),
    ).toEqual({ n: 0 });
    expect(
      await one(`SELECT count(*)::int AS n FROM ${table('api_keys')}`, []),
    ).toEqual({ n: 0 });
    expect(
      await one(
        `SELECT billing_email, billing_tax_id FROM ${table('tenant_billing')} WHERE tenant_id = $1`,
      ),
    ).toEqual({
      billing_email: null,
      billing_tax_id: '12345678901',
    });
    // Fiscal records stay for the legal retention.
    expect(
      await one(
        `SELECT status, customer_snapshot FROM ${table('nfse_invoices')} WHERE id = $1`,
        [invoiceId],
      ),
    ).toEqual({
      status: 'authorized',
      customer_snapshot: { name: 'Tomador' },
    });
    // The other workspace is untouched.
    expect(
      await one(`SELECT email FROM ${table('auth_users')} WHERE id = $1`, [
        other,
      ]),
    ).toEqual({ email: 'caio@example.com' });
    await expect(repo.isActiveMember(other, other)).resolves.toBe(true);
  });

  it('erase twice: the second is null; a deleted workspace cannot be opened', async () => {
    await expect(repo.erase(user, new Date())).resolves.toBeNull();
    await expect(repo.find(user)).resolves.toMatchObject({
      deletedAt: expect.any(Date),
    });
    await expect(repo.isActiveMember(colleague, user)).resolves.toBe(false);
  });
});
