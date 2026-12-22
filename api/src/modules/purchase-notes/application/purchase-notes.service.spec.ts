import {
  ConflictException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  BUYER_CNPJ,
  KEY_A,
  KEY_B,
  procNFe,
} from '../../../../test/fixtures/nfe/distribution';
import {
  readEvent,
  readResNFe,
  summaryOfProcNFe,
  type DistributionDocument,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import { CertificateNotFoundError } from '@/modules/certificate/domain/errors';
import type { CompanyService } from '@/modules/company/application/company.service';
import type { NfeEmissionPreconditions } from '@/modules/fiscal-core/application/nfe-emission-preconditions';
import type { IServiceFavoriteRepository } from '@/modules/service-favorites/domain/service-favorite';
import { ProductImportService } from '@/modules/service-favorites/application/product-import.service';
import type { NoteScope } from '../domain/purchase-note';
import { RecipientCertificateError } from '../domain/recipient-certificate.error';
import {
  MemoryPurchaseNotesRepository,
  ScriptedPurchaseNotesGateway,
} from '../testing/memory-purchase-notes';
import {
  procEventoNFe,
  resEvento,
  resNFe,
} from '../../../../test/fixtures/nfe/distribution';
import {
  KEY_QUERIES_PER_HOUR,
  PurchaseNotesService,
  QUEUE_MAX_ATTEMPTS,
  SEFAZ_WAIT_MS,
} from './purchase-notes.service';

const NOW = new Date('2026-12-17T13:00:00Z');
const scope: NoteScope = {
  tenantId: 't-1',
  environment: 'test',
  companyId: 'c-1',
};

function nsu(n: number): string {
  return String(n).padStart(15, '0');
}

function eventDoc(n: number, xml: string): DistributionDocument {
  return { nsu: nsu(n), kind: 'event', xml, ...readEvent(xml)! };
}

function build(
  options: {
    company?: { taxId: string; addressState?: string };
    productionEnabled?: boolean;
    accountReleased?: boolean;
  } = {},
) {
  const repository = new MemoryPurchaseNotesRepository();
  const gateway = new ScriptedPurchaseNotesGateway();
  const companies = {
    findById: jest
      .fn()
      .mockResolvedValue(
        options.company ?? { taxId: BUYER_CNPJ, addressState: 'SP' },
      ),
  } as unknown as CompanyService;
  const preconditions = {
    productionEnabled: () => options.productionEnabled ?? false,
    checkAccount: jest.fn().mockResolvedValue(
      options.accountReleased === false
        ? {
            code: 'NFE_PRODUCTION_DISABLED',
            message: 'NF-e em produção ainda não liberada para esta conta',
            details: { scope: 'account' },
          }
        : null,
    ),
  } as unknown as NfeEmissionPreconditions;
  const favorites = {
    list: jest.fn().mockResolvedValue([]),
    saveProducts: jest.fn().mockResolvedValue({ created: 2, updated: 0 }),
  } as unknown as jest.Mocked<IServiceFavoriteRepository>;
  const service = new PurchaseNotesService(
    repository,
    gateway,
    companies,
    preconditions,
    new ProductImportService(favorites),
  );
  service.clock = () => NOW;
  return { service, repository, gateway, favorites };
}

describe('PurchaseNotesService.sync', () => {
  it('stores the summaries, follows the NSU and waits an hour once caught up', async () => {
    const { service, repository, gateway } = build();
    gateway.distributions.push(
      {
        kind: 'documents',
        ultNsu: nsu(2),
        maxNsu: nsu(3),
        documents: [
          { nsu: nsu(1), kind: 'summary', summary: readResNFe(resNFe())! },
          {
            nsu: nsu(2),
            kind: 'full',
            summary: summaryOfProcNFe(procNFe({ key: KEY_B }))!,
            xml: procNFe({ key: KEY_B }),
          },
        ],
      },
      {
        kind: 'documents',
        ultNsu: nsu(3),
        maxNsu: nsu(3),
        documents: [eventDoc(3, resEvento(KEY_A))],
      },
    );

    const outcome = await service.sync(scope);

    expect(gateway.asked).toEqual([
      `distribute:${nsu(0)}`,
      `distribute:${nsu(2)}`,
    ]);
    expect(outcome.received).toBe(2);
    expect(outcome.waited).toBe(false);
    expect(outcome.state).toMatchObject({
      lastNsu: nsu(3),
      maxNsu: nsu(3),
      lastResult: 'documents',
      nextAllowedAt: new Date(NOW.getTime() + SEFAZ_WAIT_MS),
    });
    const [first, second] = repository.notes;
    expect(first).toMatchObject({ accessKey: KEY_A, status: 'cancelled' });
    expect(second).toMatchObject({ accessKey: KEY_B, hasFullXml: true });
  });

  it('keeps every event, the cancellation and the others, with its XML', async () => {
    const { service, repository, gateway } = build();
    gateway.distributions.push({
      kind: 'documents',
      ultNsu: nsu(3),
      maxNsu: nsu(3),
      documents: [
        { nsu: nsu(1), kind: 'summary', summary: readResNFe(resNFe())! },
        eventDoc(2, resEvento(KEY_A, '110110')),
        eventDoc(3, resEvento(KEY_B, '110111')),
      ],
    });

    await service.sync(scope);

    expect(repository.storedEvents).toHaveLength(2);
    expect(repository.storedEvents[0]).toMatchObject({
      accessKey: KEY_A,
      eventType: '110110',
      nsu: nsu(2),
      full: false,
    });
    // A carta de correção does not change the note; the event of a note not seen yet is kept too.
    expect(repository.notes[0]).toMatchObject({ status: 'authorized' });
    expect(repository.storedEvents[1]).toMatchObject({ accessKey: KEY_B });
  });

  it('the full event replaces its summary, and a summary never replaces the full event', async () => {
    const { service, repository, gateway } = build();
    gateway.distributions.push(
      {
        kind: 'documents',
        ultNsu: nsu(1),
        maxNsu: nsu(3),
        documents: [eventDoc(1, resEvento(KEY_A, '110110'))],
      },
      {
        kind: 'documents',
        ultNsu: nsu(3),
        maxNsu: nsu(3),
        documents: [
          eventDoc(2, procEventoNFe(KEY_A, '110110')),
          eventDoc(3, resEvento(KEY_A, '110110')),
        ],
      },
    );

    await service.sync(scope);

    expect(repository.storedEvents).toHaveLength(1);
    expect(repository.storedEvents[0]).toMatchObject({
      full: true,
      detail: 'Corrigir o endereço de entrega para a Rua B, 100',
    });
    expect(repository.storedEvents[0].xml).toContain('procEventoNFe');
  });

  it('137: keeps the NSU and waits one hour; a second click in that hour asks nothing', async () => {
    const { service, gateway } = build();
    gateway.distributions.push({
      kind: 'empty',
      ultNsu: nsu(10),
      maxNsu: nsu(10),
    });
    const first = await service.sync(scope);
    expect(first.state).toMatchObject({
      lastNsu: nsu(10),
      lastResult: 'empty',
      nextAllowedAt: new Date(NOW.getTime() + SEFAZ_WAIT_MS),
    });

    const second = await service.sync(scope);
    expect(second.waited).toBe(true);
    expect(gateway.asked).toHaveLength(1);
  });

  it('656 (consumo indevido) waits one hour and keeps the reason', async () => {
    const { service, gateway } = build();
    gateway.distributions.push({
      kind: 'throttled',
      reason: 'Rejeicao: Consumo Indevido',
    });
    const outcome = await service.sync(scope);
    expect(outcome.state).toMatchObject({
      lastResult: 'throttled',
      lastMessage: 'Rejeicao: Consumo Indevido',
      lastNsu: nsu(0),
    });
    expect(outcome.state.nextAllowedAt).toEqual(
      new Date(NOW.getTime() + SEFAZ_WAIT_MS),
    );
  });

  it('a SEFAZ that does not answer leaves the NSU and no wait', async () => {
    const { service } = build();
    const outcome = await service.sync(scope);
    expect(outcome.state).toMatchObject({
      lastResult: 'unavailable',
      lastNsu: nsu(0),
      nextAllowedAt: null,
    });
  });

  it('the NSU never goes back', async () => {
    const { service, repository, gateway } = build();
    await repository.saveSyncState(scope, { lastNsu: nsu(50) });
    gateway.distributions.push({
      kind: 'empty',
      ultNsu: nsu(7),
      maxNsu: nsu(7),
    });
    expect((await service.sync(scope)).state.lastNsu).toBe(nsu(50));
  });

  it('stops after five lots even when there is more', async () => {
    const { service, gateway } = build();
    for (let i = 1; i <= 7; i++)
      gateway.distributions.push({
        kind: 'documents',
        ultNsu: nsu(i),
        maxNsu: nsu(100),
        documents: [{ nsu: nsu(i), kind: 'ignored', reason: 'other-schema' }],
      });
    const outcome = await service.sync(scope);
    expect(gateway.asked).toHaveLength(5);
    expect(outcome.state).toMatchObject({
      lastNsu: nsu(5),
      nextAllowedAt: null,
    });
  });

  it('production stays closed while the NF-e production switch is off', async () => {
    const { service, gateway } = build({ productionEnabled: false });
    await expect(
      service.sync({ ...scope, environment: 'live' }),
    ).rejects.toMatchObject({
      response: { code: 'NFE_PRODUCTION_DISABLED' },
    });
    expect(gateway.asked).toEqual([]);
  });

  it('production also needs the account released', async () => {
    const { service } = build({
      productionEnabled: true,
      accountReleased: false,
    });
    await expect(
      service.sync({ ...scope, environment: 'live' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('a company with a CPF or without UF is not supported', async () => {
    const { service } = build({
      company: { taxId: '12345678909', addressState: 'SP' },
    });
    await expect(service.sync(scope)).rejects.toMatchObject({
      response: { code: 'PURCHASE_NOTES_COMPANY_NOT_SUPPORTED' },
    });
  });

  it('a missing certificate becomes the 422 of the NF-e routes', async () => {
    const { service, gateway } = build();
    jest
      .spyOn(gateway, 'distribute')
      .mockRejectedValue(
        new RecipientCertificateError(new CertificateNotFoundError('c-1')),
      );
    await expect(service.sync(scope)).rejects.toMatchObject({
      response: { code: 'CERTIFICATE_NOT_FOUND' },
    });
  });
});

describe('PurchaseNotesService.events', () => {
  it('lists the events of a note and gives the XML of one', async () => {
    const { service, repository } = build();
    await repository.upsert(scope, readResNFe(resNFe())!, nsu(1), null);
    const note = repository.notes[0];
    await repository.saveEvent(
      scope,
      readEvent(resEvento(KEY_A, '110110'))!,
      nsu(2),
      resEvento(KEY_A, '110110'),
    );

    const events = await service.events(scope, note.id);
    expect(events).toEqual([
      expect.objectContaining({ eventType: '110110', sequence: 1 }),
    ]);
    const file = await service.eventXml(scope, events[0].id);
    expect(file.name).toBe(`${KEY_A}-110110-1-evento.xml`);
    expect(file.xml).toContain('<resEvento');
  });

  it('an event of another company is not found', async () => {
    const { service, repository } = build();
    await repository.saveEvent(
      scope,
      readEvent(resEvento(KEY_A))!,
      nsu(2),
      resEvento(KEY_A),
    );
    const [event] = repository.storedEvents;
    await expect(
      service.eventXml({ ...scope, companyId: 'c-2' }, event.id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('PurchaseNotesService.requestXml', () => {
  async function withSummary() {
    const built = build();
    await built.repository.upsert(scope, readResNFe(resNFe())!, nsu(1), null);
    return { ...built, id: built.repository.notes[0].id };
  }

  it('registers the ciência once, then brings the full XML by key', async () => {
    const { service, gateway, repository, id } = await withSummary();
    gateway.consultations.push({
      kind: 'documents',
      ultNsu: nsu(0),
      maxNsu: nsu(0),
      documents: [
        {
          nsu: nsu(9),
          kind: 'full',
          summary: summaryOfProcNFe(procNFe())!,
          xml: procNFe(),
        },
      ],
    });
    const outcome = await service.requestXml(scope, id);
    expect(gateway.asked).toEqual([`awareness:${KEY_A}`, `consult:${KEY_A}`]);
    expect(outcome.pending).toBe(false);
    expect(outcome.note.hasFullXml).toBe(true);
    expect(repository.notes[0].awarenessSentAt).not.toBeNull();
  });

  it('when the full XML is not ready yet, says pending and does not send the ciência again', async () => {
    const { service, gateway, id } = await withSummary();
    gateway.consultations.push({
      kind: 'empty',
      ultNsu: nsu(0),
      maxNsu: nsu(0),
    });
    expect((await service.requestXml(scope, id)).pending).toBe(true);
    await service.requestXml(scope, id);
    expect(gateway.asked.filter((a) => a.startsWith('awareness'))).toHaveLength(
      1,
    );
  });

  it('a rejected ciência is a 422 with the SEFAZ reason', async () => {
    const { service, gateway, id } = await withSummary();
    gateway.awareness = {
      kind: 'rejected',
      cStat: '650',
      reason: 'Evento não permitido',
    };
    await expect(service.requestXml(scope, id)).rejects.toMatchObject({
      response: { code: 'PURCHASE_NOTE_AWARENESS_REJECTED' },
    });
  });

  it('a SEFAZ that does not answer the ciência is a 503', async () => {
    const { service, gateway, id } = await withSummary();
    gateway.awareness = { kind: 'unavailable' };
    await expect(service.requestXml(scope, id)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('a cancelled note never gets a ciência', async () => {
    const { service, gateway, repository, id } = await withSummary();
    await repository.markCancelled(scope, KEY_A);
    await expect(service.requestXml(scope, id)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(gateway.asked).toEqual([]);
  });

  it('a note of another company is not found', async () => {
    const { service, id } = await withSummary();
    await expect(
      service.requestXml({ ...scope, companyId: 'c-2' }, id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('PurchaseNotesService.manifest', () => {
  async function withSummary() {
    const built = build();
    await built.repository.upsert(scope, readResNFe(resNFe())!, nsu(1), null);
    return { ...built, id: built.repository.notes[0].id };
  }

  it('confirms the operation at the SEFAZ and records the answer', async () => {
    const { service, gateway, id } = await withSummary();
    const note = await service.manifest(scope, id, 'confirmed');
    expect(gateway.asked).toEqual([`manifestation:confirmed:${KEY_A}`]);
    expect(note.manifestation).toBe('confirmed');
    expect(note.manifestationAt).not.toBeNull();
    expect(note.manifestationReason).toBeNull();
  });

  it('"não reconheço" goes without a reason, even if one is sent', async () => {
    const { service, gateway, id } = await withSummary();
    const note = await service.manifest(
      scope,
      id,
      'unknown',
      'qualquer coisa aqui',
    );
    expect(gateway.asked).toEqual([`manifestation:unknown:${KEY_A}`]);
    expect(note.manifestationReason).toBeNull();
  });

  it('"operação não realizada" sends and keeps the trimmed reason', async () => {
    const { service, gateway, id } = await withSummary();
    const note = await service.manifest(
      scope,
      id,
      'not_done',
      '  Pedido cancelado antes da entrega ',
    );
    expect(gateway.asked).toEqual([
      `manifestation:not_done:${KEY_A}:Pedido cancelado antes da entrega`,
    ]);
    expect(note.manifestationReason).toBe('Pedido cancelado antes da entrega');
  });

  it('"operação não realizada" needs a reason of 15 characters, and nothing is sent', async () => {
    const { service, gateway, id } = await withSummary();
    await expect(
      service.manifest(scope, id, 'not_done', 'curto'),
    ).rejects.toMatchObject({
      response: { code: 'PURCHASE_NOTE_REASON_INVALID' },
    });
    await expect(
      service.manifest(scope, id, 'not_done'),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(gateway.asked).toEqual([]);
  });

  it('a note is answered once', async () => {
    const { service, gateway, id } = await withSummary();
    await service.manifest(scope, id, 'confirmed');
    await expect(service.manifest(scope, id, 'unknown')).rejects.toMatchObject({
      response: { code: 'PURCHASE_NOTE_ALREADY_ANSWERED' },
    });
    expect(gateway.asked).toHaveLength(1);
  });

  it('a rejected answer is a 422 with the SEFAZ reason and is not recorded', async () => {
    const { service, gateway, repository, id } = await withSummary();
    gateway.manifestation = {
      kind: 'rejected',
      cStat: '596',
      reason: 'Evento apresentado fora do prazo',
    };
    await expect(
      service.manifest(scope, id, 'confirmed'),
    ).rejects.toMatchObject({
      response: {
        code: 'PURCHASE_NOTE_MANIFESTATION_REJECTED',
        details: { cStat: '596' },
      },
    });
    expect(repository.notes[0].manifestation).toBeNull();
  });

  it('a SEFAZ that does not answer is a 503 and nothing is recorded', async () => {
    const { service, gateway, repository, id } = await withSummary();
    gateway.manifestation = { kind: 'unavailable' };
    await expect(
      service.manifest(scope, id, 'confirmed'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(repository.notes[0].manifestation).toBeNull();
  });

  it('a cancelled note is not answered', async () => {
    const { service, gateway, repository, id } = await withSummary();
    await repository.markCancelled(scope, KEY_A);
    await expect(
      service.manifest(scope, id, 'confirmed'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(gateway.asked).toEqual([]);
  });

  it('production stays closed while the NF-e production switch is off', async () => {
    const built = build();
    const production = { ...scope, environment: 'live' as const };
    await built.repository.upsert(
      production,
      readResNFe(resNFe())!,
      nsu(1),
      null,
    );
    await expect(
      built.service.manifest(
        production,
        built.repository.notes[0].id,
        'confirmed',
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(built.gateway.asked).toEqual([]);
  });

  it('a note of another company is not found', async () => {
    const { service, id } = await withSummary();
    await expect(
      service.manifest({ ...scope, companyId: 'c-2' }, id, 'confirmed'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('PurchaseNotesService.import', () => {
  async function withFull() {
    const built = build();
    await built.repository.upsert(
      scope,
      summaryOfProcNFe(procNFe())!,
      nsu(1),
      procNFe(),
    );
    return { ...built, id: built.repository.notes[0].id };
  }

  it('the preview saves nothing; the confirmation saves and records the import', async () => {
    const { service, favorites, repository, id } = await withFull();
    const preview = await service.import(scope, id, {
      markupPercent: 50,
      addToStock: true,
      dryRun: true,
    });
    expect(preview.dryRun).toBe(true);
    expect(preview.totals.rows).toBe(2);
    expect(favorites.saveProducts).not.toHaveBeenCalled();
    expect(repository.notes[0].importedAt).toBeNull();

    await service.import(scope, id, {
      markupPercent: 50,
      addToStock: true,
      dryRun: false,
    });
    expect(favorites.saveProducts).toHaveBeenCalledTimes(1);
    expect(repository.notes[0].importedAt).not.toBeNull();
    expect(repository.notes[0].stockAddedAt).not.toBeNull();
  });

  it('the stock of one note is added once', async () => {
    const { service, id } = await withFull();
    const input = { markupPercent: 0, addToStock: true, dryRun: false };
    await service.import(scope, id, input);
    await expect(service.import(scope, id, input)).rejects.toMatchObject({
      response: { code: 'PURCHASE_NOTE_STOCK_ALREADY_ADDED' },
    });
    // the products alone can still be imported again (prices updated)
    await expect(
      service.import(scope, id, { ...input, addToStock: false }),
    ).resolves.toMatchObject({ dryRun: false });
  });

  it('without the full XML it asks for it first', async () => {
    const { service, repository } = build();
    await repository.upsert(scope, readResNFe(resNFe())!, nsu(1), null);
    await expect(
      service.import(scope, repository.notes[0].id, {
        markupPercent: 0,
        addToStock: false,
        dryRun: true,
      }),
    ).rejects.toMatchObject({
      response: { code: 'PURCHASE_NOTE_XML_MISSING' },
    });
  });
});

describe('PurchaseNotesService XML queue', () => {
  const full = (key: string) => ({
    kind: 'documents' as const,
    ultNsu: nsu(0),
    maxNsu: nsu(0),
    documents: [
      {
        nsu: nsu(0),
        kind: 'full' as const,
        summary: summaryOfProcNFe(procNFe({ key }))!,
        xml: procNFe({ key }),
      },
    ],
  });

  async function seeded() {
    const built = build();
    await built.repository.upsert(scope, readResNFe(resNFe())!, nsu(1), null);
    await built.repository.upsert(
      scope,
      readResNFe(resNFe({ key: KEY_B }))!,
      nsu(2),
      null,
    );
    return built;
  }

  it('queues only authorized notes without the full XML, and the worker brings them', async () => {
    const { service, repository, gateway } = await seeded();
    const [a, b] = repository.notes;
    await repository.markCancelled(scope, KEY_B);

    await expect(service.queueXml(scope, [a.id, b.id])).resolves.toEqual({
      queued: 1,
      skipped: 1,
    });
    expect(gateway.asked).toEqual([]);

    gateway.consultations.push(full(KEY_A));
    await expect(service.processXmlQueue(scope)).resolves.toEqual({
      fetched: 1,
      pending: 0,
      limitedUntil: null,
    });
    expect(gateway.asked).toEqual([`awareness:${KEY_A}`, `consult:${KEY_A}`]);
    expect(repository.notes[0]).toMatchObject({
      hasFullXml: true,
      xmlRequestedAt: null,
    });
  });

  it('a note not released yet stays in the queue and leaves it after the last try', async () => {
    const { service, repository, gateway } = await seeded();
    await service.queueXml(scope, [repository.notes[0].id]);
    for (let attempt = 1; attempt <= QUEUE_MAX_ATTEMPTS; attempt++) {
      gateway.consultations.push({
        kind: 'empty',
        ultNsu: nsu(0),
        maxNsu: nsu(0),
      });
      await expect(service.processXmlQueue(scope)).resolves.toMatchObject({
        pending: 1,
      });
    }
    expect(repository.notes[0]).toMatchObject({
      xmlRequestedAt: null,
      xmlRequestError: 'A SEFAZ ainda não liberou o XML completo',
    });
    // The ciência went once, the queries by key once per try.
    expect(gateway.asked.filter((a) => a.startsWith('awareness'))).toHaveLength(
      1,
    );
  });

  it('a rejected ciência takes the note out of the queue with the reason', async () => {
    const { service, repository, gateway } = await seeded();
    gateway.awareness = {
      kind: 'rejected',
      cStat: '596',
      reason: 'Fora do prazo',
    };
    await service.queueXml(scope, [repository.notes[0].id]);
    await service.processXmlQueue(scope);
    expect(repository.notes[0].xmlRequestedAt).toBeNull();
    expect(repository.notes[0].xmlRequestError).toContain('596 Fora do prazo');
  });

  it('never asks more than 20 keys per hour, the click and the queue together', async () => {
    const { service, repository, gateway } = await seeded();
    for (let i = 0; i < KEY_QUERIES_PER_HOUR; i++)
      await repository.takeKeyQuery(scope, new Date(), KEY_QUERIES_PER_HOUR);
    await service.queueXml(scope, [repository.notes[0].id]);
    const outcome = await service.processXmlQueue(scope);
    expect(outcome.limitedUntil).toBeInstanceOf(Date);
    expect(gateway.asked.filter((a) => a.startsWith('consult'))).toEqual([]);
    expect(repository.notes[0].xmlRequestedAt).not.toBeNull();
    const error: unknown = await service
      .requestXml(scope, repository.notes[1].id)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
  });

  it('with the automatic option, every new summary goes into the queue', async () => {
    const { service, repository, gateway } = build();
    await service.setAutoRequestXml(scope, true);
    gateway.distributions.push({
      kind: 'documents',
      ultNsu: nsu(1),
      maxNsu: nsu(1),
      documents: [
        { nsu: nsu(1), kind: 'summary', summary: readResNFe(resNFe())! },
      ],
    });
    await service.sync(scope);
    expect(repository.notes[0].xmlRequestedAt).not.toBeNull();
  });

  it('without the automatic option nothing is queued by the search', async () => {
    const { service, repository, gateway } = build();
    gateway.distributions.push({
      kind: 'documents',
      ultNsu: nsu(1),
      maxNsu: nsu(1),
      documents: [
        { nsu: nsu(1), kind: 'summary', summary: readResNFe(resNFe())! },
      ],
    });
    await service.sync(scope);
    expect(repository.notes[0].xmlRequestedAt).toBeNull();
  });

  it('marks 1 to 100 notes', async () => {
    const { service } = build();
    await expect(service.queueXml(scope, [])).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('production stays closed for the queue too', async () => {
    const { service } = build({ productionEnabled: false });
    await expect(
      service.queueXml({ ...scope, environment: 'live' }, ['x']),
    ).rejects.toMatchObject({ response: { code: 'NFE_PRODUCTION_DISABLED' } });
  });
});

describe('PurchaseNotesService.recoverNsu', () => {
  it('reads one NSU again, keeps what it brings and counts it in the 20 per hour', async () => {
    const { service, repository, gateway } = build();
    await repository.saveSyncState(scope, { maxNsu: nsu(9), lastNsu: nsu(9) });
    gateway.consultations.push({
      kind: 'documents',
      ultNsu: nsu(4),
      maxNsu: nsu(9),
      documents: [
        { nsu: nsu(4), kind: 'summary', summary: readResNFe(resNFe())! },
      ],
    });
    await expect(service.recoverNsu(scope, '4')).resolves.toEqual({
      nsu: nsu(4),
      result: 'documents',
      kept: 1,
      ignored: 0,
    });
    expect(gateway.asked).toEqual([`nsu:${nsu(4)}`]);
    expect((await service.list(scope, 1, 20)).total).toBe(1);
    // The wait of one hour of the reading by NSU does not change.
    expect((await repository.syncState(scope)).lastNsu).toBe(nsu(9));
  });

  it('refuses an NSU the SEFAZ has not handed out, and stops at the hourly limit', async () => {
    const { service, repository, gateway } = build();
    await repository.saveSyncState(scope, { maxNsu: nsu(9) });
    await expect(service.recoverNsu(scope, '10')).rejects.toMatchObject({
      response: { code: 'PURCHASE_NOTES_NSU_INVALID' },
    });
    await expect(service.recoverNsu(scope, '0')).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    for (let i = 0; i < 20; i++) await repository.takeKeyQuery(scope, NOW, 20);
    await expect(service.recoverNsu(scope, '3')).rejects.toMatchObject({
      response: { code: 'PURCHASE_NOTES_KEY_LIMIT' },
    });
    expect(gateway.asked).toEqual([]);
  });
});

describe('PurchaseNotesService.returnDraft', () => {
  it('reads the devolução draft from the full XML, with the stored key', async () => {
    const { service, repository } = build();
    await repository.upsert(
      scope,
      summaryOfProcNFe(procNFe())!,
      nsu(1),
      procNFe(),
    );
    const draft = await service.returnDraft(scope, repository.notes[0].id);
    expect(draft.accessKey).toBe(repository.notes[0].accessKey);
    expect(draft.supplier.taxId).toMatch(/^\d{14}$/);
    expect(draft.items.length).toBeGreaterThan(0);
  });

  it('asks for the full XML first, and refuses an unknown note', async () => {
    const { service, repository } = build();
    await repository.upsert(scope, readResNFe(resNFe())!, nsu(1), null);
    await expect(
      service.returnDraft(scope, repository.notes[0].id),
    ).rejects.toMatchObject({
      response: { code: 'PURCHASE_NOTE_XML_MISSING' },
    });
    await expect(
      service.returnDraft(scope, '00000000-0000-4000-8000-000000000000'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
