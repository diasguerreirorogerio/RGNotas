import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import {
  CashSessionAlreadyOpenError,
  type CashSessionScope,
} from '../domain/cash-session';
import { TypeormCashSessionsRepository } from './typeorm-cash-sessions.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `cash_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyB = randomUUID();
const operator = randomUUID(),
  other = randomUUID();
const nfceA = randomUUID(),
  nfceA2 = randomUUID(),
  nfeA = randomUUID(),
  nfceB = randomUUID();

const a: CashSessionScope = { tenantId: tenantA, environment: 'test' };
const b: CashSessionScope = { tenantId: tenantB, environment: 'test' };

describePostgres('Cash sessions (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: TypeormCashSessionsRepository;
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
              ($3,$4,'Other','','11222333000343','test')`,
      [companyA, tenantA, companyB, tenantB],
    );
    const payment = (amount: string, change: string) =>
      JSON.stringify({ payments: [{ tPag: '01', amount }], change });
    for (const [id, tenant, company, model, status, number, total, pay] of [
      [
        nfceA,
        tenantA,
        companyA,
        65,
        'authorized',
        1,
        '50.00',
        payment('60.00', '10.00'),
      ],
      [
        nfceA2,
        tenantA,
        companyA,
        65,
        'authorized',
        2,
        '20.00',
        payment('20.00', '0.00'),
      ],
      [
        nfeA,
        tenantA,
        companyA,
        55,
        'authorized',
        3,
        '99.00',
        payment('99.00', '0.00'),
      ],
      [
        nfceB,
        tenantB,
        companyB,
        65,
        'authorized',
        1,
        '10.00',
        payment('10.00', '0.00'),
      ],
    ] as const)
      await admin.query(
        `INSERT INTO ${table('nfe_documents')} (id,tenant_id,company_id,environment,model,status,number,series,nat_op,id_dest,recipient,totals,payment,idempotency_key,request_hash)
         VALUES ($1,$2,$3,'test',$4,$5,$6,1,'Venda',1,'{}',$7,$8,$9,repeat('a',64))`,
        [
          id,
          tenant,
          company,
          model,
          status,
          number,
          JSON.stringify({ vNF: total }),
          pay,
          `key-${id}`,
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
    repo = new TypeormCashSessionsRepository(runtime);
  }, 60000);

  afterEach(async () => {
    await admin.query(`DELETE FROM ${table('cash_sessions')}`);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  const open = (operatorId = operator) =>
    repo.open(a, {
      companyId: companyA,
      operatorId,
      operatorName: 'Ana',
      openingFloat: '100.00',
    });

  it('opens one register per person and company', async () => {
    const session = await open();
    expect(session).toMatchObject({
      companyId: companyA,
      operatorName: 'Ana',
      openingFloat: '100.00',
      closedAt: null,
    });
    await expect(open()).rejects.toBeInstanceOf(CashSessionAlreadyOpenError);
    await expect(open(other)).resolves.toBeDefined();
    expect(await repo.current(a, companyA, operator)).toEqual(session);
    expect(await repo.current(b, companyA, operator)).toBeNull();
  });

  it('records movements and NFC-e only while open, and closes once', async () => {
    const session = await open();
    await repo.addMovement(a, session.id, {
      kind: 'withdrawal',
      amount: '30.00',
      note: 'Banco',
      userName: 'Ana',
    });
    expect(await repo.attachNote(a, session, nfceA)).toBe(true);
    expect(await repo.attachNote(a, session, nfceA)).toBe(true);
    expect(await repo.attachNote(a, session, nfeA)).toBe(false);
    expect(await repo.attachNote(a, session, nfceB)).toBe(false);
    expect(await repo.notes(a, session.id)).toEqual([
      expect.objectContaining({
        status: 'authorized',
        number: 1,
        total: '50.00',
      }),
    ]);
    expect((await repo.movements(a, session.id)).map((m) => m.amount)).toEqual([
      '30.00',
    ]);
    expect(await repo.movements(b, session.id)).toEqual([]);

    const closed = await repo.close(a, session.id, {
      countedCash: '120.00',
      expectedCash: '120.00',
      closedByName: 'Gerente',
      note: null,
    });
    expect(closed).toMatchObject({
      countedCash: '120.00',
      closedByName: 'Gerente',
    });
    expect(closed!.closedAt).not.toBeNull();
    expect(
      await repo.close(a, session.id, {
        countedCash: '1.00',
        expectedCash: '1.00',
        closedByName: 'X',
        note: null,
      }),
    ).toBeNull();
    expect(
      await repo.addMovement(a, session.id, {
        kind: 'supply',
        amount: '5.00',
        note: null,
        userName: 'Ana',
      }),
    ).toBeNull();
    expect(await repo.attachNote(a, closed!, nfceA2)).toBe(false);
    expect(await repo.current(a, companyA, operator)).toBeNull();
    expect((await repo.list(a, companyA, 10)).map((s) => s.id)).toEqual([
      session.id,
    ]);
    expect(await repo.list(b, companyA, 10)).toEqual([]);
  });

  it('keeps a note in the first register that took it', async () => {
    const first = await open();
    const second = await open(other);
    expect(await repo.attachNote(a, first, nfceA2)).toBe(true);
    expect(await repo.attachNote(a, second, nfceA2)).toBe(true);
    expect(await repo.notes(a, second.id)).toEqual([]);
    expect(await repo.notes(a, first.id)).toHaveLength(1);
  });

  it('checks the company of the workspace and environment', async () => {
    expect(await repo.companyBelongs(a, companyA)).toBe(true);
    expect(await repo.companyBelongs(a, companyB)).toBe(false);
    expect(
      await repo.companyBelongs(
        { tenantId: tenantA, environment: 'live' },
        companyA,
      ),
    ).toBe(false);
  });
});
