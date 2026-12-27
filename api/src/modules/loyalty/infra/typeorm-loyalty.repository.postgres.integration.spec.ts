import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { LoyaltyService } from '../application/loyalty.service';
import type { LoyaltyScope } from '../domain/loyalty';
import { TypeormLoyaltyRepository } from './typeorm-loyalty.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `loyalty_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyB = randomUUID();
describePostgres('Loyalty (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: TypeormLoyaltyRepository;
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
    repo = new TypeormLoyaltyRepository(runtime);
  }, 60000);

  afterEach(async () => {
    await admin.query(`DELETE FROM ${table('loyalty_entries')}`);
    await admin.query(`DELETE FROM ${table('loyalty_programs')}`);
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

  const scopeA: LoyaltyScope = {
    tenantId: tenantA,
    environment: 'test',
    companyId: companyA,
  };
  const scopeB: LoyaltyScope = {
    tenantId: tenantB,
    environment: 'test',
    companyId: companyB,
  };

  /** A sale of company A to `taxId`, with `vNF` total and `vDesc` discount. */
  async function sale(
    vNF: string,
    taxId: string | null,
    vDesc = '0.00',
    status = 'authorized',
  ): Promise<string> {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO ${table('nfe_documents')}
         (id, tenant_id, company_id, environment, model, series, number, status, nat_op, id_dest, ind_final, ind_pres, recipient, totals, payment, transport, attempt, idempotency_key, request_hash, authorized_at)
       VALUES ($1,$2,$3,'test',65,1,(SELECT COALESCE(MAX(number),0)+1 FROM ${table('nfe_documents')}),$4,'Venda',1,1,1,$5::jsonb,$6::jsonb,'{}'::jsonb,'{}'::jsonb,1,gen_random_uuid()::text,'h',now())`,
      [
        id,
        tenantA,
        companyA,
        status,
        taxId ? JSON.stringify({ taxId, name: '' }) : null,
        JSON.stringify({ vNF, vDesc }),
      ],
    );
    return id;
  }

  it('earns once per note, pays with the balance and forgets cancelled notes', async () => {
    const service = new LoyaltyService(repo);
    const cpf = '12345678909';
    // Off: nothing earned.
    const first = await sale('100.00', cpf);
    expect(await service.earn(scopeA, first)).toEqual({ earnedCents: 0 });

    await service.saveProgram(scopeA, {
      active: true,
      cashbackPercent: '5.00',
    });
    expect(await service.earn(scopeA, first)).toEqual({ earnedCents: 500 });
    expect(await service.earn(scopeA, first)).toEqual({ earnedCents: 0 });
    expect(await service.earn(scopeA, await sale('50.00', null))).toEqual({
      earnedCents: 0,
    });
    const cancelled = await sale('200.00', cpf);
    await service.earn(scopeA, cancelled);
    expect((await service.customer(scopeA, cpf)).balanceCents).toBe(1500);
    await admin.query(
      `UPDATE ${table('nfe_documents')} SET status = 'cancelled' WHERE id = $1`,
      [cancelled],
    );
    const customer = await service.customer(scopeA, '123.456.789-09');
    expect(customer.balanceCents).toBe(500);
    expect(customer.entries.map((e) => e.counts)).toEqual([false, true]);

    // Pays: not above the discount, not above the balance, once per note.
    const paid = await sale('40.00', cpf, '6.00');
    await expect(service.redeem(scopeA, paid, 700)).rejects.toMatchObject({
      response: { code: 'LOYALTY_OVER_DISCOUNT' },
    });
    await expect(service.redeem(scopeA, paid, 600)).rejects.toMatchObject({
      response: { code: 'LOYALTY_INSUFFICIENT' },
    });
    expect(await service.redeem(scopeA, paid, 400)).toEqual({
      balanceCents: 100,
    });
    expect(await service.redeem(scopeA, paid, 400)).toEqual({
      balanceCents: 100,
    });

    // Another tenant sees nothing.
    expect((await service.customer(scopeB, cpf)).balanceCents).toBe(0);
    await expect(service.earn(scopeB, first)).rejects.toMatchObject({
      response: { code: 'LOYALTY_NOTE_NOT_FOUND' },
    });
  });

  it('never lets two counters spend the same balance', async () => {
    const service = new LoyaltyService(repo);
    const cpf = '98765432100';
    await service.saveProgram(scopeA, {
      active: true,
      cashbackPercent: '10.00',
    });
    await service.earn(scopeA, await sale('100.00', cpf));
    const a = await sale('20.00', cpf, '10.00');
    const b = await sale('20.00', cpf, '10.00');
    const results = await Promise.allSettled([
      service.redeem(scopeA, a, 1000),
      service.redeem(scopeA, b, 1000),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await service.customer(scopeA, cpf)).balanceCents).toBe(0);
  });
});
