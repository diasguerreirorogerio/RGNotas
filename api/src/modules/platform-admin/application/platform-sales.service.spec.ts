import { UnprocessableEntityException } from '@nestjs/common';
import {
  fillSalesSeries,
  salesPeriods,
  salesRange,
} from './platform-sales.service';

const NOW = new Date('2026-12-16T02:00:00Z'); // still the 15th in Brasília

describe('salesRange', () => {
  it('defaults to the last 30 days of Brasília, by day', () => {
    expect(salesRange({}, NOW)).toEqual({
      from: '2026-11-16',
      to: '2026-12-15',
      group: 'day',
    });
  });

  it('goes by month above 92 days, unless asked', () => {
    expect(
      salesRange({ from: '2026-01-01', to: '2026-12-31' }, NOW).group,
    ).toBe('month');
    expect(
      salesRange({ from: '2026-01-01', to: '2026-12-31', group: 'day' }, NOW)
        .group,
    ).toBe('day');
  });

  it('refuses a reversed or too long period', () => {
    expect(() =>
      salesRange({ from: '2026-12-10', to: '2026-12-01' }, NOW),
    ).toThrow(UnprocessableEntityException);
    expect(() =>
      salesRange({ from: '2020-01-01', to: '2026-12-01' }, NOW),
    ).toThrow(UnprocessableEntityException);
  });
});

describe('salesPeriods and fillSalesSeries', () => {
  it('lists every day and every month of the period', () => {
    expect(
      salesPeriods({ from: '2026-12-30', to: '2027-01-02', group: 'day' }),
    ).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(
      salesPeriods({ from: '2026-11-15', to: '2027-02-01', group: 'month' }),
    ).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });

  it('puts a zero on each period with no sale', () => {
    const filled = fillSalesSeries({
      from: '2026-12-01',
      to: '2026-12-03',
      group: 'day',
      totals: {
        count: 1,
        amountCents: 100,
        discountCents: 0,
        reversedCount: 0,
        reversedCents: 0,
        accounts: 1,
      },
      series: [{ period: '2026-12-02', count: 1, amountCents: 100 }],
      byPlan: [],
      byProvider: [],
      byCoupon: [],
    });
    expect(filled.series).toEqual([
      { period: '2026-12-01', count: 0, amountCents: 0 },
      { period: '2026-12-02', count: 1, amountCents: 100 },
      { period: '2026-12-03', count: 0, amountCents: 0 },
    ]);
  });
});
