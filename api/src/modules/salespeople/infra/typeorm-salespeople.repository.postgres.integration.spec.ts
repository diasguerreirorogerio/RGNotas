import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { SalespeopleService } from '../application/salespeople.service';
import type { SalespersonScope } from '../domain/salesperson';
import { TypeormSalespeopleRepository } from './typeorm-salespeople.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `salespeople_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyB = randomUUID();
describePostgres('Salespeople (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: TypeormSalespeopleRepository;
  const table = (name: string) => `"${schema}"."${name}"`;

  beforeAll(async () => {
    admin = new DataSource(
      createTypeOrmOptions({ url: url!, schema, ssl: false, logging: false }),
    );
    await admin.initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.runMigrations();
    await admin.query(`INSERT INTO ${table('tenants')} (id) VALUES ($1),($2)`, [
      tenantA,
      tenantB,
    ]);
    await admin.query(
      `INSERT INTO ${table('nfse_companies')} (id,tenant_id,legal_name,trade_name,tax_id,environment) VALUES ($1,$2,'Fixture Ltda','Padaria Boa','11222333000181','test'),($3,$4,'Other','','11222333000182','test')`,
      [companyA, tenantA, companyB, tenantB],
    );
    const password = randomBytes(24).toString('hex');
    await admin.query(
      `CREATE ROLE "${role}" LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOINHERIT`,
    );
    const [owner]: Array<{ role: string }> = await admin.query(
      'SELECT current_user AS role',
    );
    for (let index = 0; index < 2; index++)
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
    repo = new TypeormSalespeopleRepository(runtime);
  }, 60000);

  afterEach(async () => {
    await admin.query(`DELETE FROM ${table('salesperson_sales')}`);
    await admin.query(`DELETE FROM ${table('salespeople')}`);
    await admin.query(`DELETE FROM ${table('nfe_documents')}`);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  const scopeA: SalespersonScope = {
    tenantId: tenantA,
    environment: 'test',
    companyId: companyA,
  };
  const scopeB: SalespersonScope = {
    tenantId: tenantB,
    environment: 'test',
    companyId: companyB,
  };

  /** A sale of `vNF` reais of company A, authorized at `at`. */
  async function sale(
    vNF: string,
    at: string,
    status = 'authorized',
    companyId = companyA,
    tenantId = tenantA,
  ): Promise<string> {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO ${table('nfe_documents')}
         (id, tenant_id, company_id, environment, model, series, number, status, nat_op, id_dest, ind_final, ind_pres, recipient, totals, payment, transport, attempt, idempotency_key, request_hash, authorized_at)
       VALUES ($1,$2,$3,'test',65,1,(SELECT COALESCE(MAX(number),0)+1 FROM ${table('nfe_documents')}),$4,'Venda',1,1,1,'{}'::jsonb,$5::jsonb,'{}'::jsonb,'{}'::jsonb,1,gen_random_uuid()::text,'h',$6)`,
      [id, tenantId, companyId, status, JSON.stringify({ vNF }), at],
    );
    return id;
  }

  it('links sales and reports the month commission, without cancelled notes or another month', async () => {
    const service = new SalespeopleService(repo);
    const ana = await service.create(scopeA, {
      name: 'Ana',
      commissionPercent: '2.50',
    });
    const bruno = await service.create(scopeA, {
      name: 'Bruno',
      commissionPercent: '5.00',
    });
    const s1 = await sale('100.00', '2026-12-01T03:00:00Z');
    const s2 = await sale('300.50', '2026-12-31T23:00:00Z');
    const cancelled = await sale('999.00', '2026-12-10T12:00:00Z', 'cancelled');
    const january = await sale('50.00', '2027-01-01T03:00:00Z');
    const november = await sale('70.00', '2026-12-01T02:59:00Z');
    for (const id of [s1, s2, cancelled, january, november])
      await service.link(scopeA, ana.id, id);
    // A note already linked keeps its first salesperson.
    await service.link(scopeA, bruno.id, s1);

    const report = await service.commissions(scopeA, '2026-12');
    expect(report.lines).toEqual([
      expect.objectContaining({
        name: 'Ana',
        notes: 2,
        total: '400.50',
        commission: '10.01',
      }),
      expect.objectContaining({
        name: 'Bruno',
        notes: 0,
        total: '0.00',
        commission: '0.00',
      }),
    ]);
  });

  it('keeps each account to its own salespeople and notes', async () => {
    const service = new SalespeopleService(repo);
    const ana = await service.create(scopeA, {
      name: 'Ana',
      commissionPercent: '1.00',
    });
    const otherSale = await sale(
      '10.00',
      '2026-12-05T12:00:00Z',
      'authorized',
      companyB,
      tenantB,
    );
    await expect(service.link(scopeA, ana.id, otherSale)).rejects.toMatchObject(
      { response: { code: 'SALESPERSON_SALE_NOT_FOUND' } },
    );
    expect(await repo.list(scopeB)).toEqual([]);
    expect(
      await repo.update(scopeB, ana.id, {
        name: 'X',
        commissionPercent: '0.00',
      }),
    ).toBeNull();
    // An inactive salesperson takes no new sales.
    await service.update(scopeA, ana.id, {
      name: 'Ana',
      commissionPercent: '1.00',
      active: false,
    });
    const mine = await sale('10.00', '2026-12-05T12:00:00Z');
    await expect(service.link(scopeA, ana.id, mine)).rejects.toMatchObject({
      response: { code: 'SALESPERSON_SALE_NOT_FOUND' },
    });
  });
});
