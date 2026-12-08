/* eslint-disable @typescript-eslint/no-unsafe-member-access -- raw SQL responses are untyped */
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import { TypeOrmTransactionContext } from '@/infra/persistence/typeorm/typeorm-transaction-context';
import { RevenueReportService } from '../application/revenue-report.service';
import { RevenueReportRepository } from './revenue-report.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('Reports integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `reports_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID();
const tenantB = randomUUID();
const companyA = randomUUID();
const companyA2 = randomUUID();
const companyB = randomUUID();
const companyLive = randomUUID();

describePostgres(
  'revenue report with PostgreSQL and restricted tenant role',
  () => {
    let admin: DataSource;
    let runtime: DataSource;
    let service: RevenueReportService;

    beforeAll(async () => {
      if (!url) throw new Error('Test database URL is required');
      admin = new DataSource(
        createTypeOrmOptions({ url, schema, ssl: false, logging: false }),
      );
      await admin.initialize();
      await admin.query(`CREATE SCHEMA "${schema}"`);
      await admin.runMigrations();
      await admin.query(`CREATE SEQUENCE "${schema}".nfe_test_number`);
      const q = (sql: string, params: unknown[]) => admin.query(sql, params);
      await q(`INSERT INTO "${schema}".tenants (id) VALUES ($1),($2)`, [
        tenantA,
        tenantB,
      ]);
      for (const [company, tenant, taxId, environment] of [
        [companyA, tenantA, '11222333000181', 'test'],
        [companyA2, tenantA, '11444777000161', 'test'],
        [companyB, tenantB, '11222333000181', 'test'],
        [companyLive, tenantA, '11222333000181', 'live'],
      ])
        await q(
          `INSERT INTO "${schema}".nfse_companies (id,tenant_id,legal_name,tax_id,environment) VALUES ($1,$2,'Fixture',$3,$4)`,
          [company, tenant, taxId, environment],
        );
      const nfse = (
        company: string,
        tenant: string,
        status: string,
        issuedAt: string,
        amount: number,
        customer: object,
        service: object,
        environment = 'test',
      ) =>
        q(
          `INSERT INTO "${schema}".nfse_invoices
           (company_id,tenant_id,environment,status,customer_snapshot,service_snapshot,tax_snapshot,amount,competence_date,issued_at,authorized_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,'{}',$7,'2026-01-01',$8::timestamptz,$8::timestamptz)`,
          [
            company,
            tenant,
            environment,
            status,
            JSON.stringify(customer),
            JSON.stringify(service),
            amount,
            issuedAt,
          ],
        );
      const nfe = async (
        model: number,
        status: string,
        issuedAt: string,
        vNF: string,
        recipient: object,
        items: Array<[string, string, string, string, string]>,
      ) => {
        const [row] = (await q(
          `INSERT INTO "${schema}".nfe_documents
           (tenant_id,company_id,environment,model,series,number,status,nat_op,id_dest,ind_final,ind_pres,recipient,totals,payment,transport,attempt,idempotency_key,request_hash,issued_at,authorized_at)
         VALUES ($1,$2,'test',$3,1,nextval('${schema}.nfe_test_number'),$4,'Venda',1,1,1,$5::jsonb,$6::jsonb,'{}'::jsonb,'{}'::jsonb,1,gen_random_uuid()::text,'h',$7::timestamptz,$7::timestamptz)
         RETURNING id`,
          [
            tenantA,
            companyA,
            model,
            status,
            JSON.stringify(recipient),
            JSON.stringify({ vNF }),
            issuedAt,
          ],
        )) as Array<{ id: string }>;
        let n = 1;
        for (const [code, description, quantity, total, discount] of items)
          await q(
            `INSERT INTO "${schema}".nfe_document_items (document_id,n_item,tenant_id,code,description,ncm,cfop,unit,quantity,unit_price,total,discount,origin,csosn,pis_cst,cofins_cst)
           VALUES ($1,$2,$3,$4,$5,'61091000','5102','UN',$6,1,$7,$8,0,'102','49','49')`,
            [
              row.id,
              n++,
              tenantA,
              code,
              description,
              quantity,
              total,
              discount,
            ],
          );
      };
      const ana = { taxId: '52998224725', name: 'Ana' };
      const dev = { code: '010101', description: 'Desenvolvimento' };
      // November and December 2026 (São Paulo time).
      await nfse(
        companyA,
        tenantA,
        'authorized',
        '2026-11-03T12:00:00Z',
        1000,
        ana,
        dev,
      );
      await nfse(
        companyA2,
        tenantA,
        'authorized',
        '2026-12-01T02:59:00Z',
        500,
        ana,
        dev,
      ); // 30/11 23:59 in São Paulo
      await nfse(
        companyA,
        tenantA,
        'authorized',
        '2026-12-10T12:00:00Z',
        200,
        { name: 'Consumidor' },
        { code: '010101', description: 'Suporte' },
      );
      await nfse(
        companyA,
        tenantA,
        'cancelled',
        '2026-12-11T12:00:00Z',
        9999,
        ana,
        dev,
      );
      await nfse(
        companyLive,
        tenantA,
        'authorized',
        '2026-12-12T12:00:00Z',
        7777,
        ana,
        dev,
        'live',
      );
      await nfse(
        companyA,
        tenantA,
        'authorized',
        '2027-01-01T03:00:00Z',
        8888,
        ana,
        dev,
      ); // 01/01 in São Paulo: outside
      await nfse(
        companyB,
        tenantB,
        'authorized',
        '2026-12-10T12:00:00Z',
        6666,
        ana,
        dev,
      );
      await nfe(
        55,
        'authorized',
        '2026-12-05T12:00:00Z',
        '310.00',
        { taxId: '11222333000181', name: 'Loja X' },
        [
          ['CAM-01', 'Camiseta', '3', '300.00', '0'],
          ['BON-01', 'Boné', '1', '20.00', '10.00'],
        ],
      );
      await nfe(
        65,
        'authorized',
        '2026-12-06T12:00:00Z',
        '100.00',
        { taxId: '', name: '' },
        [['CAM-01', 'Camiseta', '1', '100.00', '0']],
      );
      await nfe(
        55,
        'cancelled',
        '2026-12-07T12:00:00Z',
        '999.00',
        { taxId: '11222333000181', name: 'Loja X' },
        [['CAM-01', 'Camiseta', '9', '999.00', '0']],
      );
      // Taxes: the R$ 1.000 NFS-e has ISS of R$ 50 withheld and IRRF of R$ 15 (two attempts:
      // only the last counts); the NF-e items carry the approximate taxes and the Simples credit.
      const [first] = (await q(
        `SELECT id FROM "${schema}".nfse_invoices WHERE amount = 1000`,
        [],
      )) as Array<{ id: string }>;
      for (const [attempt, iss] of [
        [1, '999.00'],
        [2, '50.00'],
      ] as const)
        await q(
          `INSERT INTO "${schema}".invoice_fiscal_snapshots (invoice_id,tenant_id,company_id,tax_regime,profile_id,attempt,calculation_version,gross_amount,discount_amount,iss_amount,net_receivable_amount,result)
           VALUES ($1,$2,$3,'SIMPLES_NACIONAL',gen_random_uuid(),$4,'r1',1000,0,$5,935,$6::jsonb)`,
          [
            first.id,
            tenantA,
            companyA,
            attempt,
            iss,
            JSON.stringify({
              withholdings: [
                { tax: 'ISS', base: '1000.00', rate: '5', amount: iss },
                { tax: 'IRRF', base: '1000.00', rate: '1.5', amount: '15.00' },
              ],
            }),
          ],
        );
      await q(
        `UPDATE "${schema}".nfe_document_items SET fiscal_calc = $2::jsonb WHERE tenant_id = $1 AND code = 'CAM-01'`,
        [tenantA, JSON.stringify({ vTotTrib: '45.10', vCredICMSSN: '3.00' })],
      );
      await q(
        `INSERT INTO "${schema}".company_fiscal_profiles (id, tenant_id, company_id, tax_regime, simple_national, valid_from, source, review_status)
         VALUES (gen_random_uuid(),$1,$2,'SIMPLES_NACIONAL',true,'2026-01-01','company_api','approved'),
                (gen_random_uuid(),$1,$3,'MEI',true,'2026-01-01','company_api','approved')`,
        [tenantA, companyA, companyA2],
      );
      const password = randomBytes(24).toString('hex');
      await admin.query(
        `CREATE ROLE "${role}" LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOINHERIT`,
      );
      const [owner] = await admin.query('SELECT current_user AS role');
      execFileSync(
        'psql',
        [
          url,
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
      const runtimeUrl = new URL(url);
      runtimeUrl.username = role;
      runtimeUrl.password = password;
      runtime = new DataSource(
        createTypeOrmOptions({
          url: runtimeUrl.toString(),
          schema,
          ssl: false,
          logging: false,
        }),
      );
      await runtime.initialize();
      installRlsConnectionScope(runtime);
      service = new RevenueReportService(
        new RevenueReportRepository(
          new TypeOrmRepositoryHelper(runtime, new TypeOrmTransactionContext()),
        ),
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

    const period = { from: '2026-11-01', to: '2026-12-31' };

    it('adds up the authorized notes of the period by month, only of this account and environment', async () => {
      const report = await service.revenue(tenantA, 'test', period);
      expect(report.totals).toEqual({
        count: 5,
        amountCents: 211000,
        byType: {
          nfse: { count: 3, amountCents: 170000 },
          nfe: { count: 1, amountCents: 31000 },
          nfce: { count: 1, amountCents: 10000 },
        },
      });
      expect(
        report.byMonth.map((m) => [m.month, m.count, m.amountCents]),
      ).toEqual([
        ['2026-11', 2, 150000],
        ['2026-12', 3, 61000],
      ]);
      expect(report.truncated).toBe(false);
    });

    it('groups by customer, the consumers without a document together', async () => {
      const report = await service.revenue(tenantA, 'test', period);
      expect(report.byCustomer).toEqual([
        { taxId: '52998224725', name: 'Ana', count: 2, amountCents: 150000 },
        {
          taxId: '11222333000181',
          name: 'Loja X',
          count: 1,
          amountCents: 31000,
        },
        { taxId: null, name: 'Consumidor', count: 2, amountCents: 30000 },
      ]);
    });

    it('groups by service and product line', async () => {
      const report = await service.revenue(tenantA, 'test', period);
      expect(report.byItem).toEqual([
        {
          kind: 'service',
          code: '010101',
          description: 'Desenvolvimento',
          quantity: 2,
          count: 2,
          amountCents: 150000,
        },
        {
          kind: 'product',
          code: 'CAM-01',
          description: 'Camiseta',
          quantity: 4,
          count: 2,
          amountCents: 40000,
        },
        {
          kind: 'service',
          code: '010101',
          description: 'Suporte',
          quantity: 1,
          count: 1,
          amountCents: 20000,
        },
        {
          kind: 'product',
          code: 'BON-01',
          description: 'Boné',
          quantity: 1,
          count: 1,
          amountCents: 1000,
        },
      ]);
    });

    it('filters by type and company', async () => {
      const nfce = await service.revenue(tenantA, 'test', {
        ...period,
        type: 'nfce',
      });
      expect(nfce.totals.count).toBe(1);
      expect(nfce.byItem).toHaveLength(1);
      const second = await service.revenue(tenantA, 'test', {
        ...period,
        companyId: companyA2,
      });
      expect(second.totals).toMatchObject({ count: 1, amountCents: 50000 });
      const other = await service.revenue(tenantA, 'test', {
        ...period,
        companyId: companyB,
      });
      expect(other.totals.count).toBe(0);
      const live = await service.revenue(tenantA, 'live', period);
      expect(live.totals.amountCents).toBe(777700);
    });

    it('adds up the taxes of the period', async () => {
      const report = await service.revenue(tenantA, 'test', period);
      expect(report.taxes).toEqual({
        nfse: {
          issCents: 5000,
          issWithheldCents: 5000,
          federalWithheldCents: 1500,
          notesWithoutCalculation: 2,
        },
        products: { approximateTaxesCents: 9020, simplesCreditCents: 600 },
      });
      const other = await service.revenue(tenantB, 'test', period);
      expect(other.taxes.nfse.issCents).toBe(0);
    });

    it('compares with the months just before', async () => {
      const report = await service.revenue(tenantA, 'test', {
        from: '2026-12-01',
        to: '2026-12-31',
      });
      expect(report.previous).toMatchObject({
        from: '2026-11-01',
        to: '2026-11-30',
        totals: { count: 2, amountCents: 150000 },
      });
    });

    it('estimates the Simples from the company regime', async () => {
      const simples = await service.revenue(tenantA, 'test', {
        ...period,
        companyId: companyA,
      });
      expect(simples.simples).toMatchObject({
        available: true,
        serviceAnnex: 'III',
        productAnnex: 'I',
      });
      if (!simples.simples.available) throw new Error('expected an estimate');
      expect(simples.simples.months.map((m) => m.month)).toEqual([
        '2026-11',
        '2026-12',
      ]);
      // December: R$ 200 of services and R$ 410 of goods; RBT12 is November (R$ 1.000)
      // annualized: R$ 12.000, the first band.
      expect(simples.simples.months[1]).toMatchObject({
        serviceCents: 20000,
        productCents: 41000,
        rbt12Cents: 100000,
        monthsWithRevenue: 1,
        rbt12UsedCents: 1200000,
        estimateCents: Math.round(20000 * 0.06 + 41000 * 0.04),
      });
      const mei = await service.revenue(tenantA, 'test', {
        ...period,
        companyId: companyA2,
      });
      expect(mei.simples).toEqual({ available: false, reason: 'mei' });
    });
  },
);
