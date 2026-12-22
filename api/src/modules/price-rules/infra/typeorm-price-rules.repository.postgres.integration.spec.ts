import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { PriceRulesService } from '../application/price-rules.service';
import type { PriceRuleScope } from '../domain/price-rule';
import { TypeormPriceRulesRepository } from './typeorm-price-rules.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `price_rules_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyB = randomUUID();
describePostgres('Price rules (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: TypeormPriceRulesRepository;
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
    repo = new TypeormPriceRulesRepository(runtime);
  }, 60000);

  afterEach(async () => {
    await admin.query(`DELETE FROM ${table('product_price_rules')}`);
    await admin.query(`DELETE FROM ${table('service_favorites')}`);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  const scopeA: PriceRuleScope = { tenantId: tenantA, companyId: companyA };
  const scopeB: PriceRuleScope = { tenantId: tenantB, companyId: companyB };
  const none = {
    wholesalePrice: null,
    wholesaleMinQuantity: null,
    promoPrice: null,
    promoStartsOn: null,
    promoEndsOn: null,
  };

  async function product(kind = 'product'): Promise<string> {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO ${table('service_favorites')} (id, tenant_id, company_id, kind, label, description, unit_price, ncm, service_code)
       VALUES ($1, $2, $3, $4::text, 'Arroz', 'Arroz 5kg', 25, '10063021', CASE WHEN $4::text = 'service' THEN '010101' END)`,
      [id, tenantA, companyA, kind],
    );
    return id;
  }

  it('saves, changes and removes the rule of a product, only for its own account', async () => {
    const service = new PriceRulesService(repo);
    const id = await product();
    const saved = await service.save(scopeA, id, {
      ...none,
      wholesalePrice: '22.9',
      wholesaleMinQuantity: '10',
    });
    expect(saved).toEqual({
      productId: id,
      wholesalePrice: '22.9',
      wholesaleMinQuantity: '10',
      promoPrice: null,
      promoStartsOn: null,
      promoEndsOn: null,
    });
    await service.save(scopeA, id, {
      ...none,
      promoPrice: '19.99',
      promoStartsOn: '2026-12-20',
      promoEndsOn: '2026-12-31',
    });
    expect(await repo.list(scopeA)).toEqual([
      expect.objectContaining({
        wholesalePrice: null,
        promoPrice: '19.99',
        promoEndsOn: '2026-12-31',
      }),
    ]);
    expect(await repo.list(scopeB)).toEqual([]);
    expect(
      await repo.save(scopeB, id, { ...none, promoPrice: '1' }),
    ).toBeNull();
    expect(await service.save(scopeA, id, none)).toBeNull();
    expect(await repo.list(scopeA)).toEqual([]);
  });

  it('refuses a service, an unknown product and a half rule', async () => {
    const service = new PriceRulesService(repo);
    const serviceId = await product('service');
    await expect(
      service.save(scopeA, serviceId, {
        ...none,
        promoPrice: '1',
        promoStartsOn: '2026-12-01',
        promoEndsOn: '2026-12-02',
      }),
    ).rejects.toMatchObject({
      response: { code: 'PRICE_RULE_PRODUCT_NOT_FOUND' },
    });
    await expect(
      service.save(scopeA, randomUUID(), none),
    ).rejects.toMatchObject({
      response: { code: 'PRICE_RULE_PRODUCT_NOT_FOUND' },
    });
    const id = await product();
    await expect(
      service.save(scopeA, id, { ...none, wholesalePrice: '9' }),
    ).rejects.toMatchObject({
      response: { code: 'PRICE_RULE_WHOLESALE_INCOMPLETE' },
    });
  });
});
