/**
 * Simples Nacional (LC 123/2006, tables of LC 155/2016, in force since 2018): the DAS a month would
 * cost, from the revenue of the 12 months before it (RBT12). An estimate only: it ignores the
 * ISS/ICMS sublimit (R$ 3,6 mi), the ISS already withheld by customers, the Fator R, exempt or
 * single-phase revenue and revenue not invoiced here.
 */
export const SERVICE_ANNEXES = ['III', 'IV', 'V'] as const;
export const PRODUCT_ANNEXES = ['I', 'II'] as const;
export type ServiceAnnex = (typeof SERVICE_ANNEXES)[number];
export type ProductAnnex = (typeof PRODUCT_ANNEXES)[number];
export type SimplesAnnex = ServiceAnnex | ProductAnnex;

/** The Simples ceiling (annual gross revenue). */
export const SIMPLES_CEILING_CENTS = 480_000_000;

type Band = { upTo: number; rate: number; deduction: number };

/** Upper limit of each band (R$), nominal rate (%), amount to deduct (R$). */
const BANDS: Record<SimplesAnnex, Band[]> = {
  I: [
    { upTo: 180_000, rate: 4, deduction: 0 },
    { upTo: 360_000, rate: 7.3, deduction: 5_940 },
    { upTo: 720_000, rate: 9.5, deduction: 13_860 },
    { upTo: 1_800_000, rate: 10.7, deduction: 22_500 },
    { upTo: 3_600_000, rate: 14.3, deduction: 87_300 },
    { upTo: 4_800_000, rate: 19, deduction: 378_000 },
  ],
  II: [
    { upTo: 180_000, rate: 4.5, deduction: 0 },
    { upTo: 360_000, rate: 7.8, deduction: 5_940 },
    { upTo: 720_000, rate: 10, deduction: 13_860 },
    { upTo: 1_800_000, rate: 11.2, deduction: 22_500 },
    { upTo: 3_600_000, rate: 14.7, deduction: 85_500 },
    { upTo: 4_800_000, rate: 30, deduction: 720_000 },
  ],
  III: [
    { upTo: 180_000, rate: 6, deduction: 0 },
    { upTo: 360_000, rate: 11.2, deduction: 9_360 },
    { upTo: 720_000, rate: 13.5, deduction: 17_640 },
    { upTo: 1_800_000, rate: 16, deduction: 35_640 },
    { upTo: 3_600_000, rate: 21, deduction: 125_640 },
    { upTo: 4_800_000, rate: 33, deduction: 648_000 },
  ],
  IV: [
    { upTo: 180_000, rate: 4.5, deduction: 0 },
    { upTo: 360_000, rate: 9, deduction: 8_100 },
    { upTo: 720_000, rate: 10.2, deduction: 12_420 },
    { upTo: 1_800_000, rate: 14, deduction: 39_780 },
    { upTo: 3_600_000, rate: 22, deduction: 183_780 },
    { upTo: 4_800_000, rate: 33, deduction: 828_000 },
  ],
  V: [
    { upTo: 180_000, rate: 15.5, deduction: 0 },
    { upTo: 360_000, rate: 18, deduction: 4_500 },
    { upTo: 720_000, rate: 19.5, deduction: 9_900 },
    { upTo: 1_800_000, rate: 20.5, deduction: 17_100 },
    { upTo: 3_600_000, rate: 23, deduction: 62_100 },
    { upTo: 4_800_000, rate: 30.5, deduction: 540_000 },
  ],
};

/**
 * Effective rate (a fraction, 6 places): (RBT12 × nominal − deduction) / RBT12. Up to R$ 180 mil
 * it is the nominal rate; above the ceiling the last band is used (the company would leave the
 * Simples, which the report says apart).
 */
export function effectiveRate(annex: SimplesAnnex, rbt12Cents: number): number {
  const bands = BANDS[annex];
  const rbt12 = Math.max(0, rbt12Cents) / 100;
  const band = bands.find((b) => rbt12 <= b.upTo) ?? bands[bands.length - 1];
  if (rbt12 <= 0) return bands[0].rate / 100;
  const rate = (rbt12 * (band.rate / 100) - band.deduction) / rbt12;
  return Math.round(Math.max(0, rate) * 1e6) / 1e6;
}

export interface SimplesMonthInput {
  /** YYYY-MM. */
  month: string;
  serviceCents: number;
  productCents: number;
  /** Revenue of the 12 months before (all activities). */
  rbt12Cents: number;
  /** How many of those 12 months the company already invoiced here. */
  monthsWithRevenue: number;
}

export interface SimplesMonthEstimate extends SimplesMonthInput {
  /** The RBT12 used: the 12 months, or the average of the months so far × 12 for a new company. */
  rbt12UsedCents: number;
  serviceRate: number;
  productRate: number;
  estimateCents: number;
}

/**
 * The DAS of one month. A company with fewer than 12 months uses the average of the months it has
 * (the month itself when it has none) times 12, as LC 123 art. 18 §2 says for the first year.
 */
export function estimateMonth(
  input: SimplesMonthInput,
  annexes: { service: ServiceAnnex; product: ProductAnnex },
): SimplesMonthEstimate {
  const monthCents = input.serviceCents + input.productCents;
  const rbt12UsedCents =
    input.monthsWithRevenue >= 12
      ? input.rbt12Cents
      : input.monthsWithRevenue > 0
        ? Math.round((input.rbt12Cents / input.monthsWithRevenue) * 12)
        : monthCents * 12;
  const serviceRate = effectiveRate(annexes.service, rbt12UsedCents);
  const productRate = effectiveRate(annexes.product, rbt12UsedCents);
  return {
    ...input,
    rbt12UsedCents,
    serviceRate,
    productRate,
    estimateCents: Math.round(
      input.serviceCents * serviceRate + input.productCents * productRate,
    ),
  };
}

/** The YYYY-MM `count` months after (negative: before) `month`. */
export function addMonths(month: string, count: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (m - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}
