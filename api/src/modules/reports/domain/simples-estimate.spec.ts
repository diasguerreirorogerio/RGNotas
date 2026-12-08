import { previousPeriod } from './revenue-report';
import { addMonths, effectiveRate, estimateMonth } from './simples-estimate';

describe('Simples Nacional estimate', () => {
  it('uses the nominal rate up to R$ 180 mil and when there is no revenue yet', () => {
    expect(effectiveRate('III', 0)).toBe(0.06);
    expect(effectiveRate('III', 18_000_000)).toBe(0.06);
    expect(effectiveRate('I', 10_000_000)).toBe(0.04);
    expect(effectiveRate('V', 18_000_000)).toBe(0.155);
  });

  it('applies the deduction of the band', () => {
    // Annex III, RBT12 R$ 500.000: (500000 × 13,5% − 17640) / 500000 = 9,972%.
    expect(effectiveRate('III', 50_000_000)).toBeCloseTo(0.09972, 6);
    // Annex IV, RBT12 R$ 1.000.000: (1000000 × 14% − 39780) / 1000000 = 10,022%.
    expect(effectiveRate('IV', 100_000_000)).toBeCloseTo(0.10022, 6);
    // Annex II, last band, R$ 4.000.000: (4000000 × 30% − 720000) / 4000000 = 12%.
    expect(effectiveRate('II', 400_000_000)).toBeCloseTo(0.12, 6);
  });

  it('uses the last band above the ceiling', () => {
    expect(effectiveRate('III', 600_000_000)).toBeCloseTo(
      (6_000_000 * 0.33 - 648_000) / 6_000_000,
      6,
    );
  });

  it('annualizes the months so far for a company in its first year', () => {
    const month = estimateMonth(
      {
        month: '2026-04',
        serviceCents: 2_000_000,
        productCents: 0,
        rbt12Cents: 6_000_000,
        monthsWithRevenue: 3,
      },
      { service: 'III', product: 'I' },
    );
    expect(month.rbt12UsedCents).toBe(24_000_000);
    // RBT12 R$ 240.000, annex III: (240000 × 11,2% − 9360) / 240000 = 7,3%.
    expect(month.serviceRate).toBeCloseTo(0.073, 6);
    expect(month.estimateCents).toBe(146_000);
  });

  it('annualizes the month itself for a company with no past revenue', () => {
    const month = estimateMonth(
      {
        month: '2026-01',
        serviceCents: 1_000_000,
        productCents: 0,
        rbt12Cents: 0,
        monthsWithRevenue: 0,
      },
      { service: 'III', product: 'I' },
    );
    expect(month.rbt12UsedCents).toBe(12_000_000);
    expect(month.estimateCents).toBe(60_000);
  });

  it('moves across years', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-01', -12)).toBe('2025-01');
    expect(addMonths('2025-12', 1)).toBe('2026-01');
  });

  it('compares whole months with whole months, other periods by days', () => {
    expect(previousPeriod('2026-11-01', '2026-11-30')).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
    });
    expect(previousPeriod('2026-03-01', '2026-03-31')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(previousPeriod('2026-11-10', '2026-11-19')).toEqual({
      from: '2026-10-31',
      to: '2026-11-09',
    });
    expect(previousPeriod('2026-01-01', '2026-12-31')).toEqual({
      from: '2025-01-01',
      to: '2025-12-31',
    });
  });
});
