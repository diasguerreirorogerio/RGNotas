import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import type { QuoteFields, QuoteScope } from '../domain/quote';
import { TypeormQuotesRepository } from './typeorm-quotes.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `quotes_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyA2 = randomUUID(),
  companyLive = randomUUID(),
  companyB = randomUUID();
const invoiceA = randomUUID(),
  invoiceLive = randomUUID(),
  invoiceB = randomUUID();

const a: QuoteScope = { tenantId: tenantA, environment: 'test' };
const aLive: QuoteScope = { tenantId: tenantA, environment: 'live' };
const b: QuoteScope = { tenantId: tenantB, environment: 'test' };

const fields = (over: Partial<QuoteFields> = {}): QuoteFields => ({
  companyId: companyA,
  customer: {
    name: 'Maria Souza',
    taxId: '52998224725',
    email: 'maria@example.com',
    city: 'Recife',
    state: 'PE',
  },
  service: {
    description: 'Consultoria',
    code: '010101',
    municipalityCode: null,
  },
  amountCents: 150000,
  notes: 'Pagamento em 2x',
  validUntil: '2027-01-15',
  ...over,
});

describePostgres('Quotes (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: TypeormQuotesRepository;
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
      `INSERT INTO ${table('nfse_companies')} (id,tenant_id,legal_name,trade_name,tax_id,environment)
       VALUES ($1,$2,'Fixture Ltda','Padaria Boa','11222333000181','test'),
              ($3,$2,'Second Ltda','','11222333000262','test'),
              ($4,$5,'Other','','11222333000343','test'),
              ($6,$2,'Fixture Ltda','Padaria Boa','11222333000181','live')`,
      [companyA, tenantA, companyA2, companyB, tenantB, companyLive],
    );
    await admin.query(
      `INSERT INTO ${table('nfse_invoices')} (id,company_id,tenant_id,status,customer_snapshot,service_snapshot,tax_snapshot,amount,competence_date,environment)
       VALUES ($1,$2,$3,'queued','{}','{}','{}',1500.00,'2026-12-17','test'),
              ($4,$8,$3,'queued','{}','{}','{}',1500.00,'2026-12-17','live'),
              ($5,$6,$7,'queued','{}','{}','{}',99.00,'2026-12-17','test')`,
      [
        invoiceA,
        companyA,
        tenantA,
        invoiceLive,
        invoiceB,
        companyB,
        tenantB,
        companyLive,
      ],
    );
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
    repo = new TypeormQuotesRepository(runtime);
  }, 60000);

  afterEach(async () => {
    await admin.query(`DELETE FROM ${table('quotes')}`);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('numbers quotes per workspace and environment, also when created at once', async () => {
    const created = await Promise.all(
      Array.from({ length: 5 }, () => repo.create(a, fields())),
    );
    expect(created.map((q) => q.number).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(
      (await repo.create(aLive, fields({ companyId: companyLive }))).number,
    ).toBe(1);
    expect((await repo.create(b, fields({ companyId: companyB }))).number).toBe(
      1,
    );
    expect(created[0]).toMatchObject({
      tenantId: tenantA,
      environment: 'test',
      customer: { name: 'Maria Souza', taxId: '52998224725' },
      service: { code: '010101', municipalityCode: null },
      amountCents: 150000,
      validUntil: '2027-01-15',
      status: 'open',
    });
  });

  it('sees only the quotes of its own workspace and environment', async () => {
    const mine = await repo.create(a, fields());
    const theirs = await repo.create(b, fields({ companyId: companyB }));
    expect(await repo.byId(a, theirs.id)).toBeNull();
    expect(await repo.byId(aLive, mine.id)).toBeNull();
    expect((await repo.list(a, { limit: 50, offset: 0 })).items).toEqual([
      expect.objectContaining({ id: mine.id }),
    ]);
    expect(await repo.companyBelongs(a, companyB)).toBe(false);
    expect(await repo.companyBelongs(a, companyA2)).toBe(true);
    expect(await repo.companyBelongs(a, companyLive)).toBe(false);
    expect(await repo.companyBelongs(aLive, companyLive)).toBe(true);
    expect(await repo.invoice(a, invoiceB)).toBeNull();
    expect(await repo.invoice(a, invoiceLive)).toBeNull();
    expect(await repo.invoice(a, invoiceA)).toEqual({
      companyId: companyA,
      status: 'queued',
    });
    expect(await repo.delete(a, theirs.id, ['open'])).toBe(false);
    expect(
      await admin.query(`SELECT id FROM ${table('quotes')} WHERE id = $1`, [
        theirs.id,
      ]),
    ).toHaveLength(1);
    await expect(
      runtime.query(`SELECT * FROM ${table('quotes')}`),
    ).resolves.toEqual([]);
  });

  it('filters by status and company, newest first', async () => {
    const first = await repo.create(a, fields());
    const second = await repo.create(a, fields({ companyId: companyA2 }));
    await repo.setStatus(a, second.id, 'accepted', ['open']);
    expect(
      (await repo.list(a, { status: 'accepted', limit: 50, offset: 0 })).items,
    ).toEqual([expect.objectContaining({ id: second.id })]);
    expect(
      (await repo.list(a, { companyId: companyA, limit: 50, offset: 0 })).items,
    ).toEqual([expect.objectContaining({ id: first.id })]);
    const page = await repo.list(a, { limit: 1, offset: 0 });
    expect(page.total).toBe(2);
    expect(page.items.map((q) => q.number)).toEqual([2]);
  });

  it('changes a quote only from the allowed statuses, and bills it once', async () => {
    const quote = await repo.create(a, fields());
    expect(
      await repo.update(a, quote.id, fields({ amountCents: 990 }), ['open']),
    ).toMatchObject({ amountCents: 990 });
    const at = new Date('2026-12-17T15:00:00Z');
    expect(await repo.markInvoiced(a, quote.id, invoiceA, at)).toMatchObject({
      status: 'invoiced',
      invoiceId: invoiceA,
      invoicedAt: at,
    });
    expect(await repo.markInvoiced(a, quote.id, invoiceA, at)).toBeNull();
    expect(
      await repo.update(a, quote.id, fields(), ['open', 'accepted']),
    ).toBeNull();
    expect(
      await repo.setStatus(a, quote.id, 'open', [
        'open',
        'accepted',
        'declined',
      ]),
    ).toBeNull();
    expect(await repo.delete(a, quote.id, ['open', 'accepted'])).toBe(false);
  });

  it('refuses an invoiced quote without its invoice at the database', async () => {
    const quote = await repo.create(a, fields());
    await expect(
      admin.query(
        `UPDATE ${table('quotes')} SET status = 'invoiced' WHERE id = $1`,
        [quote.id],
      ),
    ).rejects.toThrow(/ck_quotes_invoiced/);
  });
});
