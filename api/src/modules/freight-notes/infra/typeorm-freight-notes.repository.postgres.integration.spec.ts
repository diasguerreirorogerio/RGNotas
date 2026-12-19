import { randomUUID } from 'node:crypto';
import {
  CTE_KEY,
  CTE_KEY_B,
  TAKER_CNPJ,
  procCTe,
  procEventoCTe,
} from '../../../../test/fixtures/cte/distribution';
import {
  readProcCTe,
  readProcEventoCTe,
  type CteDistributionAnswer,
} from '@/infra/external/cte/cte-distribution';
import type { CompanyService } from '@/modules/company/application/company.service';
import type { NfeEmissionPreconditions } from '@/modules/fiscal-core/application/nfe-emission-preconditions';
import {
  createPostgresHarness,
  describePostgres,
  type PostgresHarness,
} from '@/modules/nfe/testing/postgres-harness';
import { TypeormFiscalEventsRepository } from '@/modules/fiscal-events/infra/typeorm-fiscal-events.repository';
import { FreightNotesService } from '../application/freight-notes.service';
import type { FreightNotesGateway, FreightScope } from '../domain/freight-note';
import { TypeormFreightNotesRepository } from './typeorm-freight-notes.repository';

describePostgres('CT-e de frete on PostgreSQL', () => {
  let h: PostgresHarness;
  let repo: TypeormFreightNotesRepository;
  let scope: FreightScope;
  const answers: CteDistributionAnswer[] = [];
  const asked: string[] = [];

  const gateway = {
    distribute: jest.fn((_company: unknown, ultNsu: string) => {
      asked.push(ultNsu);
      return Promise.resolve(
        answers.shift() ?? { kind: 'empty', ultNsu, maxNsu: ultNsu },
      );
    }),
  } as unknown as FreightNotesGateway;
  const companies = {
    findById: jest.fn().mockResolvedValue({
      taxId: '11.222.333/0001-81',
      addressState: 'GO',
    }),
  } as unknown as CompanyService;
  const preconditions = {
    productionEnabled: () => false,
  } as unknown as NfeEmissionPreconditions;

  beforeAll(async () => {
    h = await createPostgresHarness('freight');
    repo = new TypeormFreightNotesRepository(h.runtime);
    scope = {
      tenantId: h.tenantId,
      environment: 'test',
      companyId: h.companyId,
    };
  }, 120000);

  afterAll(async () => {
    await h.close();
  });

  it('reads by NSU, stores CT-e and events, and waits one hour once caught up', async () => {
    const service = new FreightNotesService(
      repo,
      gateway,
      companies,
      preconditions,
    );
    const now = new Date('2026-12-19T12:00:00Z');
    service.clock = () => now;
    // The cancellation of the second CT-e comes before the CT-e itself.
    answers.push(
      {
        kind: 'documents',
        ultNsu: '000000000000002',
        maxNsu: '000000000000003',
        documents: [
          {
            nsu: '1',
            kind: 'cte',
            data: readProcCTe(procCTe())!,
            xml: procCTe(),
          },
          {
            nsu: '2',
            kind: 'event',
            data: readProcEventoCTe(procEventoCTe(CTE_KEY_B))!,
            xml: procEventoCTe(CTE_KEY_B),
          },
        ],
      },
      {
        kind: 'documents',
        ultNsu: '000000000000003',
        maxNsu: '000000000000003',
        documents: [
          {
            nsu: '3',
            kind: 'cte',
            data: readProcCTe(
              procCTe({
                key: CTE_KEY_B,
                toma: '0',
                destCnpj: '55666777000188',
              }),
            )!,
            xml: procCTe({ key: CTE_KEY_B, toma: '0' }),
          },
        ],
      },
    );
    const outcome = await service.sync(scope);
    expect(asked).toEqual(['000000000000000', '000000000000002']);
    expect(outcome).toMatchObject({
      received: 2,
      waited: false,
      state: {
        lastNsu: '000000000000003',
        lastResult: 'documents',
        nextAllowedAt: new Date('2026-12-19T13:00:00Z'),
      },
    });
    await expect(service.sync(scope)).resolves.toMatchObject({
      waited: true,
      received: 0,
    });
    expect(asked).toHaveLength(2);

    const { items, total } = await service.list(scope, {
      page: 1,
      pageSize: 20,
    });
    expect(total).toBe(2);
    const first = items.find((item) => item.accessKey === CTE_KEY)!;
    expect(first).toMatchObject({
      number: '456',
      issuerName: 'Transportes Rápidos & Cia',
      amount: '350.75',
      takerRole: 'recipient',
      companyIsTaker: true,
      origin: 'Anápolis/GO',
      status: 'authorized',
    });
    const second = items.find((item) => item.accessKey === CTE_KEY_B)!;
    expect(second).toMatchObject({
      status: 'cancelled',
      companyIsTaker: false,
      events: [expect.objectContaining({ eventType: '110111' })],
    });
    await expect(
      service.list(scope, { page: 1, pageSize: 20, takerOnly: true }),
    ).resolves.toMatchObject({ total: 1 });
    await expect(
      service.list(scope, { page: 1, pageSize: 20, from: '2026-12-11' }),
    ).resolves.toMatchObject({ total: 0 });

    await expect(service.noteXml(scope, first.id)).resolves.toEqual({
      name: `${CTE_KEY}-procCTe.xml`,
      xml: procCTe(),
    });
    await expect(
      service.eventXml(scope, second.events[0].id),
    ).resolves.toMatchObject({ name: `${CTE_KEY_B}-110111-1-evento.xml` });
    await expect(
      service.noteXml({ ...scope, tenantId: randomUUID() }, first.id),
    ).rejects.toMatchObject({ response: { code: 'FREIGHT_NOTE_NOT_FOUND' } });
    const panel = new TypeormFiscalEventsRepository(h.runtime);
    await expect(
      panel.list(
        { ...scope, sees: { nfe: true, nfse: false } },
        { page: 1, pageSize: 50, model: 'cte' },
      ),
    ).resolves.toMatchObject({
      total: 1,
      items: [
        expect.objectContaining({
          source: 'received_cte',
          eventType: '110111',
          documentNumber: '456',
          counterpartName: 'Transportes Rápidos & Cia',
          eventXmlId: second.events[0].id,
        }),
      ],
    });
  });

  it('a block of the SEFAZ stops the reading for one hour; production stays closed', async () => {
    const service = new FreightNotesService(
      repo,
      gateway,
      companies,
      preconditions,
    );
    service.clock = () => new Date('2026-12-19T15:00:00Z');
    answers.push({ kind: 'throttled', reason: 'Consumo indevido' });
    await expect(service.sync(scope)).resolves.toMatchObject({
      state: {
        lastResult: 'throttled',
        lastMessage: 'Consumo indevido',
        nextAllowedAt: new Date('2026-12-19T16:00:00Z'),
      },
    });
    await expect(
      service.sync({ ...scope, environment: 'live' }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'NFE_PRODUCTION_DISABLED' }),
    });
    await expect(service.setAutoSync(scope, true)).resolves.toMatchObject({
      autoSync: true,
    });
    await expect(
      repo.dueForAutoSync(h.tenantId, new Date('2026-12-19T17:00:00Z')),
    ).resolves.toEqual([scope]);
    expect(TAKER_CNPJ).toBe('11222333000181');
  });
});
