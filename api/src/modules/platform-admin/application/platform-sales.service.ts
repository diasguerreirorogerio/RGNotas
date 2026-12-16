import { UnprocessableEntityException } from '@nestjs/common';
import type {
  PlatformSalesGroup,
  PlatformSalesRange,
  PlatformSalesReport,
} from '../platform-admin.contract';

const DAY_MS = 86_400_000;
/** Longest period one report covers. */
export const SALES_MAX_DAYS = 731;
/** Up to this many days the chart goes by day; above, by month. */
export const SALES_DAILY_MAX_DAYS = 92;

/** Today in Brasília, YYYY-MM-DD. */
function today(now: Date): string {
  return new Date(now.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
}

function shift(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** The period asked, with the defaults (the last 30 days) and its limits checked. */
export function salesRange(
  input: { from?: string; to?: string; group?: PlatformSalesGroup },
  now: Date = new Date(),
): PlatformSalesRange {
  const to = input.to ?? today(now);
  const from = input.from ?? shift(to, -29);
  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs) || fromMs > toMs)
    throw new UnprocessableEntityException({
      code: 'SALES_RANGE_INVALID',
      message: 'from must be a day on or before to',
    });
  const days = (toMs - fromMs) / DAY_MS + 1;
  if (days > SALES_MAX_DAYS)
    throw new UnprocessableEntityException({
      code: 'SALES_RANGE_TOO_LONG',
      message: `The period can have at most ${SALES_MAX_DAYS} days`,
    });
  return {
    from,
    to,
    group: input.group ?? (days > SALES_DAILY_MAX_DAYS ? 'month' : 'day'),
  };
}

/** Every day (YYYY-MM-DD) or month (YYYY-MM) of the period, in order. */
export function salesPeriods(range: PlatformSalesRange): string[] {
  const periods: string[] = [];
  if (range.group === 'day') {
    for (let day = range.from; day <= range.to; day = shift(day, 1))
      periods.push(day);
    return periods;
  }
  let [year, month] = range.from.split('-').map(Number) as [number, number];
  const last = range.to.slice(0, 7);
  for (;;) {
    const period = `${year}-${String(month).padStart(2, '0')}`;
    if (period > last) break;
    periods.push(period);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return periods;
}

/** The chart with a zero for each period with no sale. */
export function fillSalesSeries(
  report: PlatformSalesReport,
): PlatformSalesReport {
  const sold = new Map(report.series.map((point) => [point.period, point]));
  return {
    ...report,
    series: salesPeriods(report).map(
      (period) => sold.get(period) ?? { period, count: 0, amountCents: 0 },
    ),
  };
}
