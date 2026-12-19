import { randomUUID } from 'node:crypto';
import {
  KEY_A,
  KEY_B,
  procEventoNFe,
  resEvento,
  resNFe,
} from '../../../../test/fixtures/nfe/distribution';
import {
  readEvent,
  readResNFe,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import {
  createPostgresHarness,
  describePostgres,
  type PostgresHarness,
} from '@/modules/nfe/testing/postgres-harness';
import { TypeormPurchaseNotesRepository } from '@/modules/purchase-notes/infra/typeorm-purchase-notes.repository';
import type { FiscalEventScope } from '../domain/fiscal-event';
import { TypeormFiscalEventsRepository } from './typeorm-fiscal-events.repository';

describePostgres('Painel de eventos on PostgreSQL', () => {
  let h: PostgresHarness;
  let repo: TypeormFiscalEventsRepository;
  let notes: TypeormPurchaseNotesRepository;
  let scope: FiscalEventScope;

  beforeAll(async () => {
    h = await createPostgresHarness('fevents');
    repo = new TypeormFiscalEventsRepository(h.runtime);
    notes = new TypeormPurchaseNotesRepository(h.runtime);
    scope = {
      tenantId: h.tenantId,
      environment: 'test',
      companyId: h.companyId,
      sees: { nfe: true, nfse: true },
    };
    const noteScope = {
      tenantId: h.tenantId,
      environment: 'test' as const,
      companyId: h.companyId,
    };
    // A received note, answered, with a correction letter and a cancellation of another note.
    await notes.upsert(noteScope, readResNFe(resNFe())!, '1', null);
    const [note] = (await notes.list({ ...noteScope, page: 1, pageSize: 5 }))
      .items;
    await notes.markAwareness(noteScope, note.id, '891260000000001');
    await notes.saveEvent(
      noteScope,
      readEvent(procEventoNFe(KEY_A))!,
      '2',
      procEventoNFe(KEY_A),
    );
    await notes.saveEvent(
      noteScope,
      readEvent(resEvento(KEY_B, '110111'))!,
      '3',
      resEvento(KEY_B, '110111'),
    );
    // An NF-e the company issued, with a rejected correction letter.
    const document = randomUUID();
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfe_documents
         (id, tenant_id, company_id, environment, model, series, number, status, nat_op, id_dest, ind_final, ind_pres, recipient, totals, payment, transport, attempt, idempotency_key, request_hash)
       VALUES ($1,$2,$3,'test',55,1,77,'authorized','Venda',1,1,1,'{"name":"Cliente Bom","taxId":"12345678000195"}'::jsonb,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,1,gen_random_uuid()::text,'h')`,
      [document, h.tenantId, h.companyId],
    );
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfe_document_events (tenant_id,document_id,tp_evento,n_seq,status,c_stat,x_motivo,created_at)
       VALUES ($1,$2,'110110',1,'rejected','573','Duplicidade de evento',$3)`,
      [h.tenantId, document, new Date('2026-12-18T10:00:00Z')],
    );
    // An NFS-e with a cancellation the portal reported.
    const invoice = randomUUID();
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfse_invoices (id,company_id,tenant_id,status,customer_snapshot,service_snapshot,tax_snapshot,amount,competence_date,environment,nfse_number)
       VALUES ($1,$2,$3,'cancelled','{"name":"Tomador Ltda","taxId":"99888777000166"}','{}','{}',10,'2026-12-01','test',15)`,
      [invoice, h.companyId, h.tenantId],
    );
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfse_invoice_events (invoice_id,from_status,to_status,source,portal_event,portal_nsu,created_at)
       VALUES ($1,'authorized','cancelled','portal','CANCELAMENTO',10,$2)`,
      [invoice, new Date('2026-12-17T10:00:00Z')],
    );
  }, 120000);

  afterAll(async () => {
    await h.close();
  });

  const page = { page: 1, pageSize: 50 };

  it('lists the events of every source, newest first', async () => {
    const { items, total } = await repo.list(scope, page);
    expect(total).toBe(5);
    const byId = new Map(items.map((item) => [item.id.split(':')[0], item]));
    expect(byId.get('issued')).toMatchObject({
      direction: 'issued',
      model: 'nfe',
      eventType: '110110',
      description: 'Carta de correção',
      status: 'rejected',
      documentNumber: '77',
      counterpartName: 'Cliente Bom',
      detail: '573 Duplicidade de evento',
    });
    expect(byId.get('nfse')).toMatchObject({
      model: 'nfse',
      eventType: 'CANCELAMENTO',
      documentNumber: '15',
      counterpartName: 'Tomador Ltda',
    });
    expect(byId.get('awareness')).toMatchObject({
      source: 'answer',
      eventType: '210210',
      counterpartName: 'Fornecedor Atacado & Cia',
    });
    const received = items.filter((item) => item.source === 'received');
    expect(received.map((item) => item.eventType).sort()).toEqual([
      '110110',
      '110111',
    ]);
    expect(received.every((item) => item.eventXmlId)).toBe(true);
    expect(received.find((i) => i.eventType === '110110')).toMatchObject({
      documentNumber: '123',
      detail: 'Corrigir o endereço de entrega para a Rua B, 100',
    });
  });

  it('filters by direction, model, type, status, period, search and what asks for action', async () => {
    const count = async (filter: object) =>
      (await repo.list(scope, { ...page, ...filter })).total;
    await expect(count({ direction: 'issued' })).resolves.toBe(2);
    await expect(count({ model: 'nfse' })).resolves.toBe(1);
    await expect(count({ eventTypes: ['110111'] })).resolves.toBe(1);
    await expect(count({ status: 'rejected' })).resolves.toBe(1);
    await expect(
      count({
        from: new Date('2026-12-17T03:00:00Z'),
        to: new Date('2026-12-18T03:00:00Z'),
      }),
    ).resolves.toBe(1);
    await expect(count({ search: 'cliente' })).resolves.toBe(1);
    await expect(count({ search: '99.888.777' })).resolves.toBe(1);
    await expect(count({ search: '%' })).resolves.toBe(0);
    await expect(count({ actionable: true })).resolves.toBe(3);
  });

  it('shows each source only to who may see it, and nothing to another tenant', async () => {
    await expect(
      repo.list({ ...scope, sees: { nfe: false, nfse: true } }, page),
    ).resolves.toMatchObject({ total: 1 });
    await expect(
      repo.list({ ...scope, sees: { nfe: true, nfse: false } }, page),
    ).resolves.toMatchObject({ total: 4 });
    await expect(
      repo.list({ ...scope, tenantId: randomUUID() }, page),
    ).resolves.toMatchObject({ total: 0 });
  });

  it('counts unanswered notes, close deadlines, received cancellations and rejections', async () => {
    await expect(
      repo.summary(scope, new Date('2026-12-15T12:00:00Z')),
    ).resolves.toEqual({
      unanswered: 1,
      deadlineSoon: 0,
      receivedCancellations: 1,
      rejectedIssued: 1,
    });
    // 80 days after the note was issued, its 90 days end in 10.
    await expect(
      repo.summary(scope, new Date('2027-02-28T12:00:00Z')),
    ).resolves.toMatchObject({ unanswered: 1, deadlineSoon: 1 });
    await expect(
      repo.summary(scope, new Date('2027-04-01T12:00:00Z')),
    ).resolves.toMatchObject({ unanswered: 0, deadlineSoon: 0 });
  });

  it('sums up the last day for the daily e-mail, and keeps the on/off per company', async () => {
    const now = new Date(Date.now() + 3_600_000);
    const digest = await repo.digest(
      scope,
      new Date(Date.now() - 3_600_000),
      now,
    );
    expect(digest.cancelledPurchases).toHaveLength(1);
    expect(digest.correctedPurchases).toBe(1);
    expect(digest.searchStopped).toBe(false);
    // The rejected correction letter was written in this run (updated_at is now).
    expect(digest.rejectedIssued).toBe(1);
    const quiet = await repo.digest(
      scope,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2026-01-02T00:00:00Z'),
    );
    expect(quiet).toMatchObject({
      cancelledPurchases: [],
      correctedPurchases: 0,
      rejectedIssued: 0,
    });

    await expect(repo.digestEnabled(scope)).resolves.toBe(false);
    await repo.setDigest(scope, true);
    await expect(repo.digestEnabled(scope)).resolves.toBe(true);
    // Test companies never get the e-mail: only live ones are listed.
    await expect(repo.digestCompanies(h.tenantId)).resolves.toEqual([]);
    const live = { ...scope, environment: 'live' as const };
    await repo.setDigest(live, true);
    await expect(repo.digestCompanies(h.tenantId)).resolves.toEqual([
      h.companyId,
    ]);
    await repo.setDigest(live, false);
    await expect(repo.digestCompanies(h.tenantId)).resolves.toEqual([]);
  });

  it('the health tells where the readings stand and which kept NSUs have gaps', async () => {
    const noteScope = {
      tenantId: h.tenantId,
      environment: 'test' as const,
      companyId: h.companyId,
    };
    // Kept NSUs so far: 1, 2 and 3. A note at 6 leaves 4 and 5 without a document.
    await notes.upsert(
      noteScope,
      { ...readResNFe(resNFe())!, accessKey: '3'.repeat(44) },
      '6',
      null,
    );
    await notes.saveSyncState(noteScope, {
      lastNsu: '000000000000006',
      maxNsu: '000000000000008',
      lastResult: 'throttled',
      lastMessage: 'Consumo indevido',
    });
    await expect(repo.health(scope)).resolves.toMatchObject({
      purchaseNotes: {
        lastResult: 'throttled',
        lastNsu: '000000000000006',
        maxNsu: '000000000000008',
        missingNsus: ['5', '4'],
        missingCount: 2,
      },
      freight: null,
      portal: null,
    });
    await expect(
      repo.health({ ...scope, sees: { nfe: false, nfse: true } }),
    ).resolves.toMatchObject({ purchaseNotes: null, freight: null });
  });
});
