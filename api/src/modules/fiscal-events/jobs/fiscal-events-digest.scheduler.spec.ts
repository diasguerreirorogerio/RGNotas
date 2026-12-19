import type { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import type { ICompanyRepository } from '@/modules/company/domain/company.repository';
import type { ApplicationEventBus } from '@/shared/events/application-event-bus';
import type {
  FiscalEventDigest,
  FiscalEventsRepository,
} from '../domain/fiscal-event';
import {
  FiscalEventsDigestScheduler,
  hasNews,
  saoPauloDay,
} from './fiscal-events-digest.scheduler';

const quiet: FiscalEventDigest = {
  cancelledPurchases: [],
  correctedPurchases: 0,
  deadlineSoon: 0,
  rejectedIssued: 0,
  searchStopped: false,
};

function build(digests: Record<string, FiscalEventDigest | Error>) {
  const discovery = {
    visit: jest.fn(async (_kind: string, work: (t: string) => Promise<void>) =>
      work('t1'),
    ),
  } as unknown as TenantWorkDiscovery;
  const repository = {
    digestCompanies: jest.fn().mockResolvedValue(Object.keys(digests)),
    digest: jest.fn((scope: { companyId: string }) => {
      const value = digests[scope.companyId];
      return value instanceof Error
        ? Promise.reject(value)
        : Promise.resolve(value);
    }),
  } as unknown as FiscalEventsRepository;
  const companies = {
    findByIdAndTenantId: jest.fn((id: string) =>
      Promise.resolve(
        id === 'gone' ? null : { tradeName: null, legalName: `Empresa ${id}` },
      ),
    ),
  } as unknown as ICompanyRepository;
  const bus = { publishBestEffort: jest.fn() };
  const scheduler = new FiscalEventsDigestScheduler(
    discovery,
    repository,
    companies,
    bus as unknown as ApplicationEventBus,
  );
  scheduler.clock = () => new Date('2026-12-19T11:05:00Z');
  return { scheduler, bus, repository, discovery };
}

describe('FiscalEventsDigestScheduler', () => {
  it('a quiet day has no news; any line is news', () => {
    expect(hasNews(quiet)).toBe(false);
    expect(hasNews({ ...quiet, deadlineSoon: 1 })).toBe(true);
    expect(hasNews({ ...quiet, searchStopped: true })).toBe(true);
    expect(
      hasNews({
        ...quiet,
        cancelledPurchases: [{ number: '1', supplier: null }],
      }),
    ).toBe(true);
  });

  it('the day is the São Paulo day', () => {
    expect(saoPauloDay(new Date('2026-12-20T02:00:00Z'))).toBe('2026-12-19');
    expect(saoPauloDay(new Date('2026-12-20T03:00:00Z'))).toBe('2026-12-20');
  });

  it('sends one notice per live company with news, about the last 24 hours', async () => {
    const { scheduler, bus, repository, discovery } = build({
      c1: { ...quiet, correctedPurchases: 2 },
      c2: quiet,
      gone: { ...quiet, deadlineSoon: 1 },
      broken: new Error('boom'),
      c3: { ...quiet, rejectedIssued: 1 },
    });
    await scheduler.run();
    expect(discovery.visit).toHaveBeenCalledWith(
      'fiscal-events-digest',
      expect.any(Function),
    );
    expect(repository.digest).toHaveBeenCalledWith(
      expect.objectContaining({ companyId: 'c1', environment: 'live' }),
      new Date('2026-12-18T11:05:00Z'),
      new Date('2026-12-19T11:05:00Z'),
    );
    const sent = bus.publishBestEffort.mock.calls.map(
      ([event]: [{ notice: { companyId: string } }]) => event.notice,
    );
    expect(sent).toEqual([
      expect.objectContaining({
        kind: 'fiscal-events-digest',
        companyId: 'c1',
        companyName: 'Empresa c1',
        day: '2026-12-19',
        correctedPurchases: 2,
      }),
      expect.objectContaining({ companyId: 'c3', rejectedIssued: 1 }),
    ]);
  });
});
