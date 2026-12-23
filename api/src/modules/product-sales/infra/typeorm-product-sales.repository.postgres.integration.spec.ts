import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import { TypeOrmTransactionContext } from '@/infra/persistence/typeorm/typeorm-transaction-context';
import {
  buildProductSales,
  type ProductSalesScope,
} from '../domain/product-sales';
import { TypeormProductSalesRepository } from './typeorm-product-sales.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `psales_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyB = randomUUID();
const shirt = randomUUID(),
  pants = randomUUID(),
  hat = randomUUID(),
  sock = randomUUID();

describePostgres('Product sales (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: TypeormProductSalesRepository;
  const table = (name: string) => `"${schema}"."${name}"`;
  let number = 0;

  const note = async (input: {
    tenant?: string;
    company?: string;
    model?: 55 | 65;
    status?: string;
    tpNf?: 0 | 1;
    finNfe?: 1 | 2 | 4;
    at: string;
    items: Array<
      [code: string, description: string, quantity: string, total: string]
    >;
  }) => {
    const tenant = input.tenant ?? tenantA;
    const [row]: Array<{ id: string }> = await admin.query(
      `INSERT INTO ${table('nfe_documents')}
         (tenant_id,company_id,environment,model,series,number,status,nat_op,id_dest,recipient,totals,payment,
          idempotency_key,request_hash,issued_at,authorized_at,tp_nf,fin_nfe)
       VALUES ($1,$2,'test',$3,1,$4,$5,'Venda',1,'{}','{}','{}',$6,repeat('a',64),$7::timestamptz,$7::timestamptz,$8,$9)
       RETURNING id`,
      [
        tenant,
        input.company ?? companyA,
        input.model ?? 65,
        ++number,
        input.status ?? 'authorized',
        `key-${randomUUID()}`,
        input.at,
        input.tpNf ?? 1,
        input.finNfe ?? 1,
      ],
    );
    let n = 1;
    for (const [code, description, quantity, total] of input.items)
      await admin.query(
        `INSERT INTO ${table('nfe_document_items')} (document_id,n_item,tenant_id,code,description,ncm,cfop,unit,quantity,unit_price,total,discount,origin,csosn,pis_cst,cofins_cst)
         VALUES ($1,$2,$3,$4,$5,'61091000','5102','UN',$6,1,$7,0,0,'102','49','49')`,
        [row.id, n++, tenant, code, description, quantity, total],
      );
  };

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
      `INSERT INTO ${table('nfse_companies')} (id,tenant_id,legal_name,trade_name,tax_id,environment)
       VALUES ($1,$2,'Fixture Ltda','Loja','11222333000181','test'),
              ($3,$4,'Other','','11222333000343','test')`,
      [companyA, tenantA, companyB, tenantB],
    );
    for (const [id, tenant, company, code, description, stock] of [
      [shirt, tenantA, companyA, 'A1', 'Camiseta', '8'],
      [pants, tenantA, companyA, 'B1', 'Calça', '3'],
      [hat, tenantA, companyA, 'C1', 'Boné', '12'],
      [sock, tenantB, companyB, 'A1', 'Meia', '1'],
    ] as const)
      await admin.query(
        `INSERT INTO ${table('service_favorites')} (id,tenant_id,company_id,kind,label,description,code,unit,stock_quantity,ncm,unit_price)
         VALUES ($1,$2,$3,'product',$5,$7,$4,'UN',$6,'61091000',10)`,
        [id, tenant, company, code, description, stock, description],
      );

    // In December: two NFC-e of shirts, an NF-e of pants and a shirt given back.
    await note({
      at: '2026-12-02T15:00:00Z',
      items: [
        ['A1', 'Camiseta', '2', '40.00'],
        ['X9', 'Avulso', '1', '5.00'],
      ],
    });
    await note({
      at: '2026-12-10T15:00:00Z',
      items: [['A1', 'camiseta azul', '1', '20.00']],
    });
    await note({
      model: 55,
      at: '2026-12-11T15:00:00Z',
      items: [['B1', 'Calça', '1', '90.00']],
    });
    await note({
      model: 55,
      tpNf: 0,
      finNfe: 4,
      at: '2026-12-12T15:00:00Z',
      items: [['A1', 'Camiseta', '1', '20.00']],
    });
    // Left out: a complementar, a cancelled NFC-e, another company, a sale after the period.
    await note({
      model: 55,
      finNfe: 2,
      at: '2026-12-13T15:00:00Z',
      items: [['B1', 'Calça', '1', '9.00']],
    });
    await note({
      status: 'cancelled',
      at: '2026-12-14T15:00:00Z',
      items: [['C1', 'Boné', '1', '30.00']],
    });
    await note({
      tenant: tenantB,
      company: companyB,
      at: '2026-12-14T15:00:00Z',
      items: [['A1', 'Meia', '1', '7.00']],
    });
    await note({
      at: '2026-12-17T15:00:00Z',
      items: [['A1', 'Camiseta', '5', '100.00']],
    });
    // Before the period: the hat's last sale, eight months ago.
    await note({
      at: '2026-04-20T15:00:00Z',
      items: [['C1', 'Boné', '1', '30.00']],
    });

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
    repo = new TypeormProductSalesRepository(
      new TypeOrmRepositoryHelper(runtime, new TypeOrmTransactionContext()),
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

  const scope: ProductSalesScope = {
    tenantId: tenantA,
    environment: 'test',
    companyId: companyA,
    from: '2026-12-01',
    to: '2026-12-15',
  };

  it('nets the devoluções, leaves out complementar, cancelled and other companies, and finds the idle products', async () => {
    const [rows, catalog] = await Promise.all([
      repo.rows(scope),
      repo.catalog(scope),
    ]);
    const report = buildProductSales(
      scope,
      rows,
      catalog,
      new Date('2026-12-18T00:00:00Z'),
    );
    expect(report.products).toEqual([
      expect.objectContaining({
        productId: pants,
        quantity: '1',
        returned: '0',
        amount: '90.00',
        notes: 1,
        stockQuantity: '3.0000',
      }),
      expect.objectContaining({
        productId: shirt,
        quantity: '2',
        returned: '1',
        amount: '40.00',
        notes: 2,
        description: 'Camiseta',
        lastSoldAt: '2026-12-10T15:00:00.000Z',
      }),
      expect.objectContaining({
        productId: null,
        code: 'X9',
        description: 'Avulso',
        quantity: '1',
        amount: '5.00',
      }),
    ]);
    expect(report.idle).toEqual([
      expect.objectContaining({
        productId: hat,
        stockQuantity: '12.0000',
        lastSoldAt: '2026-04-20T15:00:00.000Z',
      }),
    ]);
    expect(report.totals).toMatchObject({
      quantityLines: 3,
      amount: '135.00',
      returnedAmount: '20.00',
    });
  });

  it('never sees another account', async () => {
    const other = { ...scope, tenantId: tenantB, companyId: companyA };
    expect(await repo.rows(other)).toEqual([]);
    expect(await repo.catalog(other)).toEqual([]);
    const own = { ...scope, tenantId: tenantB, companyId: companyB };
    expect((await repo.catalog(own)).map((p) => p.id)).toEqual([sock]);
  });
});
