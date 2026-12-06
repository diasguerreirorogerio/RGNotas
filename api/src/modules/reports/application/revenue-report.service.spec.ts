import { BadRequestException } from '@nestjs/common';
import { RevenueReportService } from './revenue-report.service';
import { periodProblem } from '../domain/revenue-report';

function setup(customers = 2) {
  const repository = {
    months: jest.fn(async () => [
      {
        month: '2026-11',
        type: 'nfse' as const,
        count: 2,
        amountCents: 150000,
      },
      { month: '2026-12', type: 'nfse' as const, count: 1, amountCents: 20000 },
      { month: '2026-12', type: 'nfce' as const, count: 1, amountCents: 10000 },
    ]),
    customers: jest.fn(async () =>
      Array.from({ length: customers }, (_, i) => ({
        taxId: String(i),
        name: `C${i}`,
        count: 1,
        amountCents: 100,
      })),
    ),
    items: jest.fn(async () => []),
  };
  return { service: new RevenueReportService(repository), repository };
}

describe('RevenueReportService', () => {
  it('shapes the months and the totals by type', async () => {
    const { service, repository } = setup();
    const report = await service.revenue('t1', 'test', {
      from: '2026-11-01',
      to: '2026-12-31',
    });
    expect(report.totals).toEqual({
      count: 4,
      amountCents: 180000,
      byType: {
        nfse: { count: 3, amountCents: 170000 },
        nfe: { count: 0, amountCents: 0 },
        nfce: { count: 1, amountCents: 10000 },
      },
    });
    expect(report.byMonth[1]).toMatchObject({
      month: '2026-12',
      count: 2,
      amountCents: 30000,
    });
    expect(report.type).toBe('all');
    expect(repository.months).toHaveBeenCalledWith(
      't1',
      'test',
      expect.objectContaining({
        types: ['nfse', 'nfe', 'nfce'],
        companyId: null,
      }),
    );
  });

  it('asks only the chosen type and company', async () => {
    const { service, repository } = setup();
    await service.revenue('t1', 'live', {
      from: '2026-01-01',
      to: '2026-01-31',
      type: 'nfe',
      companyId: 'c1',
    });
    expect(repository.items).toHaveBeenCalledWith(
      't1',
      'live',
      expect.objectContaining({ types: ['nfe'], companyId: 'c1' }),
      1001,
    );
  });

  it('lists at most 1000 customers and says when there were more', async () => {
    const { service } = setup(1001);
    const report = await service.revenue('t1', 'test', {
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(report.byCustomer).toHaveLength(1000);
    expect(report.truncated).toBe(true);
  });

  it('refuses a bad period with REPORT_PERIOD_INVALID', async () => {
    const { service } = setup();
    const error = await service
      .revenue('t1', 'test', { from: '2026-12-31', to: '2026-01-01' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      code: 'REPORT_PERIOD_INVALID',
    });
  });
});

describe('periodProblem', () => {
  it('accepts up to 731 days and real dates only', () => {
    expect(periodProblem('2026-01-01', '2026-01-01')).toBeNull();
    expect(periodProblem('2025-01-01', '2026-12-31')).toBeNull();
    expect(periodProblem('2025-01-01', '2027-01-02')).toMatch(/731/);
    expect(periodProblem('2026-02-30', '2026-03-01')).toMatch(/dates/);
    expect(periodProblem('2026-1-1', '2026-03-01')).toMatch(/dates/);
  });
});
