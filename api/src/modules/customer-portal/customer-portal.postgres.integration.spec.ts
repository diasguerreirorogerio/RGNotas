import { randomUUID } from 'node:crypto';
import {
  createPostgresHarness,
  describePostgres,
  type PostgresHarness,
} from '@/modules/nfe/testing/postgres-harness';
import { TypeOrmCustomerPortalRepository } from './infra/customer-portal.repository';

const TAX_ID = '52998224725';

describePostgres('Customer page on PostgreSQL', () => {
  let h: PostgresHarness;
  let repo: TypeOrmCustomerPortalRepository;

  beforeAll(async () => {
    h = await createPostgresHarness('custportal');
    repo = new TypeOrmCustomerPortalRepository(h.helper);
  }, 120000);

  afterAll(async () => {
    await h.close();
  });

  const link = () => ({
    tenantId: h.tenantId,
    environment: 'live' as const,
    companyId: h.liveCompanyId,
    taxId: TAX_ID,
    tokenHash: randomUUID().replace(/-/g, '').padEnd(64, '0'),
    tokenCiphertext: 'enc',
  });

  const addInvoice = async (taxId: string, status: string, at: string) => {
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfse_invoices (id, tenant_id, company_id, environment, status, idempotency_key, request_hash, customer_snapshot, service_snapshot, tax_snapshot, amount, competence_date, dps_number, nfse_number, issued_at, authorized_at)
       VALUES ($1,$2,$3,'live',$4,$5,repeat('a',64),$6,'{}','{}',150.00,'2026-01-01',$7,$8,$9,$9)`,
      [
        randomUUID(),
        h.tenantId,
        h.liveCompanyId,
        status,
        randomUUID(),
        JSON.stringify({ taxId, name: 'Maria' }),
        Math.floor(Math.random() * 1e9),
        42,
        at,
      ],
    );
  };

  it('keeps one active link per customer, finds it by the token and forgets it once revoked', async () => {
    const first = link();
    expect(await repo.insert(first)).toBe(true);
    expect(await repo.insert({ ...link() })).toBe(false);
    expect((await repo.findActiveByTokenHash(first.tokenHash))?.taxId).toBe(
      TAX_ID,
    );
    await repo.revokeActive(h.tenantId, h.liveCompanyId, TAX_ID);
    expect(await repo.findActiveByTokenHash(first.tokenHash)).toBeNull();
    expect(
      await repo.findActive(h.tenantId, h.liveCompanyId, TAX_ID),
    ).toBeNull();
  });

  it('lists the authorized and cancelled notes of the customer only, newest first, within the period', async () => {
    await addInvoice('529.982.247-25', 'authorized', '2026-11-01T12:00:00Z');
    await addInvoice(TAX_ID, 'cancelled', '2026-12-01T12:00:00Z');
    await addInvoice(TAX_ID, 'rejected', '2026-12-02T12:00:00Z');
    await addInvoice('11222333000181', 'authorized', '2026-12-03T12:00:00Z');
    await addInvoice(TAX_ID, 'authorized', '2023-01-01T12:00:00Z');
    const data = await repo.customerData(
      link(),
      new Date('2024-12-20T00:00:00Z'),
      60,
    );
    expect(data?.customerName).toBe('Maria');
    expect(
      data?.documents.map((d) => [d.kind, d.status, d.amountCents]),
    ).toEqual([
      ['nfse', 'cancelled', 15000],
      ['nfse', 'authorized', 15000],
    ]);
    expect(data?.receivables).toEqual([]);
  });
});
