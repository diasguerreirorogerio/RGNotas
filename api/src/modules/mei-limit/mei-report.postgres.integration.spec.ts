import { randomUUID } from 'node:crypto';
import {
  createPostgresHarness,
  describePostgres,
  type PostgresHarness,
} from '@/modules/nfe/testing/postgres-harness';
import { CANCEL_EVENT_TYPES } from '@/modules/portal-sync/application/portal-event';
import { TypeOrmMeiReportRepository } from './infra/mei-report.repository';

describePostgres('MEI monthly report on PostgreSQL', () => {
  let h: PostgresHarness;
  let repo: TypeOrmMeiReportRepository;

  beforeAll(async () => {
    h = await createPostgresHarness('meireport');
    repo = new TypeOrmMeiReportRepository(h.helper);
  }, 120000);

  afterAll(async () => {
    await h.close();
  });

  const addInvoice = async (
    amount: number,
    at: string,
    status = 'authorized',
  ) => {
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfse_invoices (id, tenant_id, company_id, environment, status, idempotency_key, request_hash, customer_snapshot, service_snapshot, tax_snapshot, amount, competence_date, dps_number, issued_at, authorized_at)
       VALUES ($1,$2,$3,'live',$4,$5,repeat('a',64),'{}','{}','{}',$6,'2026-01-01',$7,$8,$8)`,
      [
        randomUUID(),
        h.tenantId,
        h.liveCompanyId,
        status,
        randomUUID(),
        amount,
        Math.floor(Math.random() * 1e9),
        at,
      ],
    );
  };

  /** An authorized live NF-e with one item per CFOP, each item worth `total` (goods) less `discount`. */
  const addNfe = async (
    at: string,
    items: Array<{ cfop: string; total: string; discount?: string }>,
    options: { tpNf?: number; finNfe?: number } = {},
  ) => {
    const id = randomUUID();
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfe_documents (id, tenant_id, company_id, environment, model, nat_op, id_dest, recipient, totals, payment, idempotency_key, request_hash, status, series, number, issued_at, authorized_at, tp_nf, fin_nfe)
       VALUES ($1,$2,$3,'live',55,'Venda',1,'{}','{"vNF":"0"}','{}',$4,repeat('a',64),'authorized',1,$5,$6,$6,$7,$8)`,
      [
        id,
        h.tenantId,
        h.liveCompanyId,
        randomUUID(),
        Math.floor(Math.random() * 1e9),
        at,
        options.tpNf ?? 1,
        options.finNfe ?? 1,
      ],
    );
    let n = 1;
    for (const item of items)
      await h.admin.query(
        `INSERT INTO "${h.schema}".nfe_document_items (document_id, n_item, tenant_id, code, description, ncm, cfop, unit, quantity, unit_price, total, discount, origin, csosn, pis_cst, cofins_cst)
         VALUES ($1,$2,$3,'A','Item','61091000',$4,'UN',1,$5,$5,$6,0,'102','49','49')`,
        [id, n++, h.tenantId, item.cfop, item.total, item.discount ?? '0'],
      );
  };

  it('splits the month into services (NFS-e), commerce and industry (by the CFOP of the items)', async () => {
    await addInvoice(300, '2026-05-10T12:00:00Z');
    await addInvoice(999, '2026-05-10T12:00:00Z', 'cancelled');
    await addNfe('2026-05-11T12:00:00Z', [
      { cfop: '5102', total: '100.00', discount: '10.00' },
      { cfop: '5101', total: '50.00' },
    ]);
    // A devolução of a customer (entrada) is not revenue.
    await addNfe('2026-05-12T12:00:00Z', [{ cfop: '1202', total: '20.00' }], {
      tpNf: 0,
      finNfe: 4,
    });
    const months = await repo.withNote(
      h.tenantId,
      h.liveCompanyId,
      2026,
      CANCEL_EVENT_TYPES,
    );
    expect(months.get(5)).toEqual({
      commerce: 9000,
      industry: 5000,
      services: 30000,
    });
    expect(months.get(4)).toBeUndefined();
  });

  it('keeps what was sold without a note, one row per month', async () => {
    await repo.setWithoutNote(h.tenantId, h.liveCompanyId, 2026, 7, {
      commerce: 1050,
      industry: 0,
      services: 200,
    });
    await repo.setWithoutNote(h.tenantId, h.liveCompanyId, 2026, 7, {
      commerce: 500,
      industry: 0,
      services: 0,
    });
    const months = await repo.withoutNote(h.tenantId, h.liveCompanyId, 2026);
    expect([...months.entries()]).toEqual([
      [7, { commerce: 500, industry: 0, services: 0 }],
    ]);
    expect(await repo.companyIsLive(h.tenantId, h.liveCompanyId)).toBe(true);
    expect(await repo.companyIsLive(h.tenantId, h.companyId)).toBe(false);
  });
});
