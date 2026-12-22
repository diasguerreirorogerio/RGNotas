import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { PayablesService } from '../application/payables.service';
import type { PayableScope } from '../domain/payable';
import { TypeormPayablesRepository } from './typeorm-payables.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `payables_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyB = randomUUID();
const KEY = '35261211222333000181550010000004561123456789';

/** A received NF-e with two installments in `cobr/dup`. */
const NOTE_XML =
  '<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe' +
  KEY +
  '" versao="4.00"><cobr><fat><nFat>456</nFat><vOrig>300.00</vOrig><vLiq>300.00</vLiq></fat>' +
  '<dup><nDup>001</nDup><dVenc>2027-01-10</dVenc><vDup>150.00</vDup></dup>' +
  '<dup><nDup>002</nDup><dVenc>2027-02-10</dVenc><vDup>150.00</vDup></dup>' +
  '</cobr></infNFe></NFe></nfeProc>';

describePostgres('Payables (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: TypeormPayablesRepository;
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
    repo = new TypeormPayablesRepository(runtime);
  }, 60000);

  afterEach(async () => {
    await admin.query(`DELETE FROM ${table('payables')}`);
    await admin.query(`DELETE FROM ${table('purchase_notes')}`);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  const scopeA: PayableScope = {
    tenantId: tenantA,
    environment: 'test',
    companyId: companyA,
  };
  const scopeB: PayableScope = {
    tenantId: tenantB,
    environment: 'test',
    companyId: companyB,
  };

  it('imports each installment of the purchase notes once, and only for its own account', async () => {
    await admin.query(
      `INSERT INTO ${table('purchase_notes')} (tenant_id, environment, company_id, access_key, issuer_tax_id, issuer_name, total_amount, status, full_xml)
       VALUES ($1, 'test', $2, $3, '99888777000166', 'Distribuidora Boa Ltda', 300, 'authorized', $4)`,
      [tenantA, companyA, KEY, NOTE_XML],
    );
    const service = new PayablesService(repo);
    expect(await service.importFromPurchaseNotes(scopeA)).toEqual({
      notesRead: 1,
      created: 2,
    });
    expect(await service.importFromPurchaseNotes(scopeA)).toEqual({
      notesRead: 1,
      created: 0,
    });
    const items = await repo.list(scopeA, {});
    expect(
      items.map((item) => [item.installment, item.dueDate, item.amount]),
    ).toEqual([
      ['001', '2027-01-10', '150.00'],
      ['002', '2027-02-10', '150.00'],
    ]);
    expect(items[0]).toMatchObject({
      supplierName: 'Distribuidora Boa Ltda',
      supplierTaxId: '99888777000166',
      description: 'NF-e 456',
      status: 'open',
    });
    expect(await repo.list(scopeB, {})).toEqual([]);
    expect(await service.importFromPurchaseNotes(scopeB)).toEqual({
      notesRead: 0,
      created: 0,
    });
  });

  it('creates a bill by hand, marks it paid and filters by status', async () => {
    const created = await repo.create(scopeA, {
      supplierName: 'Energia',
      dueDate: '2027-01-05',
      amount: '89.90',
    });
    expect(created).toMatchObject({ status: 'open', amount: '89.90' });
    const paid = await repo.setStatus(scopeA, created.id, 'paid', new Date());
    expect(paid?.status).toBe('paid');
    expect(await repo.list(scopeA, { status: 'open' })).toEqual([]);
    expect(await repo.list(scopeA, { status: 'paid' })).toHaveLength(1);
    // Another account cannot touch it.
    expect(await repo.setStatus(scopeB, created.id, 'open', null)).toBeNull();
  });
});
