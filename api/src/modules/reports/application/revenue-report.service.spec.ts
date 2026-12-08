import { BadRequestException } from '@nestjs/common';
import { RevenueReportService } from './revenue-report.service';
import { periodProblem } from '../domain/revenue-report';

const TAXES = {
  nfse: {
    issCents: 500,
    issWithheldCents: 200,
    federalWithheldCents: 0,
    notesWithoutCalculation: 0,
  },
  products: { approximateTaxesCents: 300, simplesCreditCents: 0 },
};

function setup(
  customers = 2,
  regime: string | null = 'SIMPLES_NACIONAL',
  history: Array<{
    month: string;
    type: 'nfse' | 'nfe';
    amountCents: number;
  }> = [],
) {
  const repository = {
    taxes: jest.fn(async () => TAXES),
    companyRegime: jest.fn(async () => regime as never),
    months: jest.fn(async (_t: string, _e: string, filter: { from: string }) =>
      filter.from < '2026-01-01'
        ? history.map((h) => ({ ...h, count: 1 }))
        : filter.from < '2026-11-01'
          ? [
              {
                month: '2026-09',
                type: 'nfse' as const,
                count: 1,
                amountCents: 90000,
              },
            ]
          : [
              {
                month: '2026-11',
                type: 'nfse' as const,
                count: 2,
                amountCents: 150000,
              },
              {
                month: '2026-12',
                type: 'nfse' as const,
                count: 1,
                amountCents: 20000,
              },
              {
                month: '2026-12',
                type: 'nfce' as const,
                count: 1,
                amountCents: 10000,
              },
            ],
    ),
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

  it('compares with the period of the same length just before and passes the taxes on', async () => {
    const { service, repository } = setup();
    const report = await service.revenue('t1', 'test', {
      from: '2026-11-01',
      to: '2026-12-31',
    });
    expect(report.previous).toMatchObject({
      from: '2026-09-01',
      to: '2026-10-31',
      totals: { count: 1, amountCents: 90000 },
    });
    expect(repository.months).toHaveBeenCalledWith(
      't1',
      'test',
      expect.objectContaining({ from: '2026-09-01', to: '2026-10-31' }),
    );
    expect(report.taxes).toBe(TAXES);
  });

  it('estimates the Simples only for one company in the Simples', async () => {
    const all = setup();
    await expect(
      all.service.revenue('t1', 'test', {
        from: '2026-11-01',
        to: '2026-12-31',
      }),
    ).resolves.toMatchObject({
      simples: { available: false, reason: 'company_required' },
    });
    for (const [regime, reason] of [
      ['MEI', 'mei'],
      ['LUCRO_PRESUMIDO', 'not_simples'],
      [null, 'not_simples'],
    ] as const) {
      const { service } = setup(2, regime);
      await expect(
        service.revenue('t1', 'test', {
          from: '2026-11-01',
          to: '2026-12-31',
          companyId: 'c1',
        }),
      ).resolves.toMatchObject({ simples: { available: false, reason } });
    }
  });

  it('estimates each whole month from the 12 months before it', async () => {
    // A full year of R$ 30.000 a month before December: RBT12 R$ 360.000 (band 2).
    const history: Array<{
      month: string;
      type: 'nfse' | 'nfe';
      amountCents: number;
    }> = Array.from({ length: 12 }, (_, i) => ({
      month: `2025-${String(i + 1).padStart(2, '0')}`,
      type: 'nfse',
      amountCents: 3_000_000,
    }));
    history.push({ month: '2026-01', type: 'nfe', amountCents: 1_000_000 });
    const { service, repository } = setup(2, 'SIMPLES_NACIONAL', history);
    const report = await service.revenue('t1', 'test', {
      from: '2026-01-10',
      to: '2026-01-20',
      companyId: 'c1',
      serviceAnnex: 'III',
      productAnnex: 'I',
    });
    expect(repository.months).toHaveBeenCalledWith(
      't1',
      'test',
      expect.objectContaining({
        from: '2025-01-01',
        to: '2026-01-31',
        companyId: 'c1',
        types: ['nfse', 'nfe', 'nfce'],
      }),
    );
    if (!report.simples.available) throw new Error('expected an estimate');
    const [january] = report.simples.months;
    expect(january).toMatchObject({
      month: '2026-01',
      serviceCents: 0,
      productCents: 1_000_000,
      rbt12Cents: 36_000_000,
      monthsWithRevenue: 12,
      rbt12UsedCents: 36_000_000,
    });
    // Annex I at R$ 360.000: (360000 × 7,3% − 5940) / 360000 = 5,65%.
    expect(january?.productRate).toBeCloseTo(0.0565, 6);
    expect(report.simples.estimateCents).toBe(56_500);
    expect(report.simples.aboveCeiling).toBe(false);
  });
});
