import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createPostgresHarness,
  describePostgres,
  type PostgresHarness,
} from '@/modules/nfe/testing/postgres-harness';
import { TypeormFiscalEventsRepository } from '@/modules/fiscal-events/infra/typeorm-fiscal-events.repository';
import { ReceivedNfseService } from '../application/received-nfse.service';
import type { ReceivedNfseScope } from '../domain/received-nfse';
import { TypeormReceivedNfseRepository } from './typeorm-received-nfse.repository';

const XML = readFileSync(
  join(
    __dirname,
    '../../invoice/infra/danfse/__fixtures__/authorized-nfse.xml',
  ),
  'utf8',
);
/** City, environment, type of inscription, the provider's CNPJ and the rest of a 50-character key. */
const key = (cnpj: string, tail: string) =>
  `520870711${cnpj}${tail}`.padEnd(50, '0');
const RECEIVED = key('61469487000140', '1');
const OTHER = key('99888777000166', '2');
const OWN = key('11222333000181', '3');

describePostgres('NFS-e recebidas on PostgreSQL', () => {
  let h: PostgresHarness;
  let repo: TypeormReceivedNfseRepository;
  let service: ReceivedNfseService;
  let scope: ReceivedNfseScope;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    h = await createPostgresHarness('rnfse');
    repo = new TypeormReceivedNfseRepository(h.runtime);
    service = new ReceivedNfseService(repo);
    scope = {
      tenantId: h.tenantId,
      environment: 'test',
      companyId: h.companyId,
    };
    const insert = async (
      name: string,
      nsu: number,
      accessKey: string,
      type: 'NFSE' | 'EVENTO',
      eventType: string | null,
      xml: string,
      generatedAt: string,
    ) => {
      const [row] = await h.admin.query<Array<{ id: string }>>(
        `INSERT INTO "${h.schema}".portal_documents
           (tenant_id, company_id, environment, nsu, access_key, document_type, event_type, xml, generated_at)
         VALUES ($1, $2, 'test', $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          h.tenantId,
          h.companyId,
          nsu,
          accessKey,
          type,
          eventType,
          xml,
          new Date(generatedAt),
        ],
      );
      ids[name] = row.id;
    };
    await insert(
      'received',
      1,
      RECEIVED,
      'NFSE',
      null,
      XML,
      '2026-12-10T12:00:00Z',
    );
    await insert(
      'cancel',
      2,
      RECEIVED,
      'EVENTO',
      'CANCELAMENTO',
      '<evento>cancelamento</evento>',
      '2026-12-11T12:00:00Z',
    );
    await insert(
      'other',
      3,
      OTHER,
      'NFSE',
      null,
      '<NFSe>não é um XML que se leia</NFSe>',
      '2026-12-12T12:00:00Z',
    );
    // The company's own note, issued elsewhere: not a received one.
    await insert('own', 4, OWN, 'NFSE', null, XML, '2026-12-13T12:00:00Z');
    await insert(
      'ownEvent',
      5,
      OWN,
      'EVENTO',
      'CANCELAMENTO',
      '<evento/>',
      '2026-12-14T12:00:00Z',
    );
  }, 120000);

  afterAll(async () => {
    await h.close();
  });

  const page = { page: 1, pageSize: 20 };

  it('lists only the notes other providers issued to the company, newest first, read from the XML', async () => {
    const { items, total } = await service.list(scope, page);
    expect(total).toBe(2);
    expect(items.map((item) => item.accessKey)).toEqual([OTHER, RECEIVED]);
    expect(items[1]).toMatchObject({
      issuerTaxId: '61469487000140',
      issuerName: 'GREENFLOW DESENVOLVIMENTO DE SOFTWARE LTDA',
      number: '1',
      amount: 49.9,
      status: 'cancelled',
      events: [expect.objectContaining({ eventType: 'CANCELAMENTO' })],
    });
    // A note whose XML cannot be read still shows its key, provider and date.
    expect(items[0]).toMatchObject({
      issuerTaxId: '99888777000166',
      issuerName: null,
      status: 'active',
      events: [],
    });
  });

  it('filters by period, by the provider CNPJ and by text in the note', async () => {
    const count = async (query: object) =>
      (await service.list(scope, { ...page, ...query })).total;
    await expect(count({ from: '2026-12-11', to: '2026-12-31' })).resolves.toBe(
      1,
    );
    await expect(count({ q: '61.469.487' })).resolves.toBe(1);
    await expect(count({ q: 'greenflow' })).resolves.toBe(1);
    await expect(count({ q: '%' })).resolves.toBe(0);
    await expect(
      service.list({ ...scope, tenantId: randomUUID() }, page),
    ).resolves.toMatchObject({ total: 0 });
  });

  it('gives the XML of a received note and of its events, never of the company own notes', async () => {
    await expect(service.xml(scope, ids.received)).resolves.toMatchObject({
      name: `${RECEIVED}-nfse.xml`,
      xml: XML,
    });
    await expect(service.xml(scope, ids.cancel)).resolves.toMatchObject({
      name: `${RECEIVED}-evento-cancelamento.xml`,
    });
    await expect(service.xml(scope, ids.own)).rejects.toMatchObject({
      response: { code: 'RECEIVED_NFSE_NOT_FOUND' },
    });
  });

  it('shows the events of received NFS-e in the panel of events', async () => {
    const panel = new TypeormFiscalEventsRepository(h.runtime);
    const { items } = await panel.list(
      { ...scope, sees: { nfe: false, nfse: true } },
      { page: 1, pageSize: 50, direction: 'received' },
    );
    expect(items).toEqual([
      expect.objectContaining({
        source: 'received_nfse',
        model: 'nfse',
        eventType: 'CANCELAMENTO',
        documentId: ids.received,
        documentNumber: '1',
        counterpartName: 'GREENFLOW DESENVOLVIMENTO DE SOFTWARE LTDA',
        counterpartTaxId: '61469487000140',
        eventXmlId: ids.cancel,
      }),
    ]);
    await expect(
      panel.list(
        { ...scope, sees: { nfe: true, nfse: false } },
        { page: 1, pageSize: 50, direction: 'received' },
      ),
    ).resolves.toMatchObject({ total: 0 });
  });
});
