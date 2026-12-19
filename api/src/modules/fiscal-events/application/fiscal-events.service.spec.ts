import { UnprocessableEntityException } from '@nestjs/common';
import {
  FiscalEventsRepository,
  type FiscalEventFilter,
  type FiscalEventScope,
} from '../domain/fiscal-event';
import type { ICertificateRepository } from '@/modules/certificate/domain/certificate.repository';
import { FiscalEventsService } from './fiscal-events.service';

const scope: FiscalEventScope = {
  tenantId: 't',
  environment: 'test',
  companyId: 'c',
  sees: { nfe: true, nfse: true },
};

function build() {
  const filters: FiscalEventFilter[] = [];
  const repository = {
    list: jest.fn((_scope: FiscalEventScope, filter: FiscalEventFilter) => {
      filters.push(filter);
      return Promise.resolve({ items: [], total: 0 });
    }),
    summary: jest.fn().mockResolvedValue({
      unanswered: 0,
      deadlineSoon: 0,
      receivedCancellations: 0,
      rejectedIssued: 0,
    }),
    digestEnabled: jest.fn().mockResolvedValue(true),
    setDigest: jest.fn().mockResolvedValue(undefined),
    health: jest.fn().mockResolvedValue({
      purchaseNotes: null,
      freight: null,
      portal: null,
    }),
  } as unknown as FiscalEventsRepository;
  const certificates = {
    findActiveByCompanyId: jest.fn().mockResolvedValue({
      validUntil: new Date('2027-01-03T12:00:00Z'),
    }),
  } as unknown as ICertificateRepository;
  return {
    service: new FiscalEventsService(repository, certificates),
    filters,
    repository,
  };
}

describe('FiscalEventsService', () => {
  it('a period counts both days in São Paulo time', async () => {
    const { service, filters } = build();
    await service.list(scope, {
      from: '2026-12-01',
      to: '2026-12-31',
      page: 1,
      pageSize: 50,
    });
    expect(filters[0]).toMatchObject({
      from: new Date('2026-12-01T03:00:00Z'),
      to: new Date('2027-01-01T03:00:00Z'),
    });
  });

  it('an end before the start is refused', async () => {
    const { service } = build();
    await expect(
      service.list(scope, {
        from: '2026-12-31',
        to: '2026-12-01',
        page: 1,
        pageSize: 50,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('the summary is asked with the current moment', async () => {
    const { service, repository } = build();
    const now = new Date('2026-12-19T12:00:00Z');
    service.clock = () => now;
    await expect(service.summary(scope)).resolves.toMatchObject({
      unanswered: 0,
      digest: true,
    });
    expect(repository.summary).toHaveBeenCalledWith(scope, now);
  });

  it('turns the daily summary on and off', async () => {
    const { service, repository } = build();
    await expect(service.setDigest(scope, false)).resolves.toEqual({
      digest: false,
    });
    expect(repository.setDigest).toHaveBeenCalledWith(scope, false);
  });

  it('the health says how many days the certificate has left', async () => {
    const { service } = build();
    service.clock = () => new Date('2026-12-19T12:00:00Z');
    await expect(service.health(scope)).resolves.toMatchObject({
      purchaseNotes: null,
      certificate: { daysLeft: 15 },
    });
  });
});
