import { randomUUID } from 'node:crypto';
import { TypeormNfeLiveRelease } from '@/modules/fiscal-core/infra/typeorm-nfe-live-release';
import {
  createPostgresHarness,
  describePostgres,
  type PostgresHarness,
} from '../testing/postgres-harness';
import { NfeHomologationTestsQuery } from './typeorm-nfe-homologation-tests.query';

describePostgres('NF-e production readiness on PostgreSQL', () => {
  let h: PostgresHarness;

  beforeAll(async () => {
    h = await createPostgresHarness('nfeready');
  }, 120000);

  afterAll(async () => {
    await h.close();
  });

  let number = 1;
  const document = async (
    model: 55 | 65,
    status: string,
    environment = 'test',
    companyId = h.companyId,
  ): Promise<string> => {
    const id = randomUUID();
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfe_documents
         (id, tenant_id, company_id, environment, model, series, number, status, nat_op, id_dest, ind_final, ind_pres, recipient, totals, payment, transport, attempt, idempotency_key, request_hash)
       VALUES ($1,$2,$3,$4,$5,1,$6,$7,'Venda',1,1,1,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,1,gen_random_uuid()::text,'h')`,
      [id, h.tenantId, companyId, environment, model, number++, status],
    );
    return id;
  };

  it('counts what the CNPJ did in homologação and ignores production', async () => {
    const query = new NfeHomologationTestsQuery(h.helper);
    await expect(query.count(h.tenantId, '11222333000181')).resolves.toEqual({
      nfeAuthorized: 0,
      nfeCancelled: 0,
      nfeCorrected: 0,
      nfceAuthorized: 0,
      nfceCancelled: 0,
      voided: 0,
    });
    const authorized = await document(55, 'authorized');
    await document(55, 'cancelled');
    await document(55, 'rejected');
    await document(65, 'authorized');
    await document(55, 'authorized', 'live', h.liveCompanyId);
    for (const [status, tp] of [
      ['registered', '110110'],
      ['rejected', '110110'],
    ] as const)
      await h.admin.query(
        `INSERT INTO "${h.schema}".nfe_document_events (tenant_id,document_id,tp_evento,n_seq,status) VALUES ($1,$2,$3,$4,$5)`,
        [h.tenantId, authorized, tp, status === 'registered' ? 1 : 2, status],
      );
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfe_inutilizations
         (id, tenant_id, company_id, environment, model, series, start_number, end_number, justification, status)
       VALUES ($1,$2,$3,'test',65,1,900,901,'Numeração pulada por falha','homologada')`,
      [randomUUID(), h.tenantId, h.companyId],
    );
    await expect(query.count(h.tenantId, '11222333000181')).resolves.toEqual({
      nfeAuthorized: 2,
      nfeCancelled: 1,
      nfeCorrected: 1,
      nfceAuthorized: 1,
      nfceCancelled: 0,
      voided: 1,
    });
    await expect(
      query.count(h.tenantId, '99888777000166'),
    ).resolves.toMatchObject({
      nfeAuthorized: 0,
    });
  });

  it('releases and revokes production for the account with the runtime role', async () => {
    const release = new TypeormNfeLiveRelease(h.helper);
    await expect(release.releasedAt(h.tenantId)).resolves.toBeNull();
    await expect(release.set(h.tenantId, true)).resolves.toBe(true);
    const first = await release.releasedAt(h.tenantId);
    expect(first).toBeInstanceOf(Date);
    await release.set(h.tenantId, true);
    await expect(release.releasedAt(h.tenantId)).resolves.toEqual(first);
    await expect(release.set(h.tenantId, false)).resolves.toBe(true);
    await expect(release.releasedAt(h.tenantId)).resolves.toBeNull();
    await expect(release.set(randomUUID(), true)).resolves.toBe(false);
  });
});
