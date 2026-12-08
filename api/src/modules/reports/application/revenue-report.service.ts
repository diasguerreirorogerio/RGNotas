import { BadRequestException, Injectable } from '@nestjs/common';
import {
  emptyByType,
  IRevenueReportRepository,
  MAX_REPORT_ROWS,
  periodProblem,
  previousPeriod,
  REPORT_TYPES,
  type ReportAmount,
  type ReportNoteType,
  type ReportTypeFilter,
  type RevenueMonth,
  type RevenueReport,
  type RevenueReportFilter,
  type SimplesReport,
} from '../domain/revenue-report';
import {
  addMonths,
  estimateMonth,
  SIMPLES_CEILING_CENTS,
  type ProductAnnex,
  type ServiceAnnex,
  type SimplesMonthEstimate,
} from '../domain/simples-estimate';

/** The last day (YYYY-MM-DD) of a YYYY-MM month. */
function lastDayOf(month: string): string {
  const next = Date.parse(`${addMonths(month, 1)}-01T00:00:00Z`);
  return new Date(next - 86_400_000).toISOString().slice(0, 10);
}

type MonthRow = { month: string; type: ReportNoteType } & ReportAmount;

function sumTotals(rows: MonthRow[]) {
  const totals = { count: 0, amountCents: 0, byType: emptyByType() };
  for (const row of rows) {
    totals.count += row.count;
    totals.amountCents += row.amountCents;
    totals.byType[row.type].count += row.count;
    totals.byType[row.type].amountCents += row.amountCents;
  }
  return totals;
}

/** Relatórios: revenue by month, by customer and by service/product, in one answer. */
@Injectable()
export class RevenueReportService {
  constructor(private readonly repository: IRevenueReportRepository) {}

  async revenue(
    tenantId: string,
    environment: string,
    input: {
      from: string;
      to: string;
      companyId?: string | null;
      type?: ReportTypeFilter;
      serviceAnnex?: ServiceAnnex;
      productAnnex?: ProductAnnex;
    },
  ): Promise<RevenueReport> {
    const problem = periodProblem(input.from, input.to);
    if (problem)
      throw new BadRequestException({
        code: 'REPORT_PERIOD_INVALID',
        message: problem,
      });
    const type = input.type ?? 'all';
    const filter: RevenueReportFilter = {
      from: input.from,
      to: input.to,
      companyId: input.companyId || null,
      types: type === 'all' ? [...REPORT_TYPES] : [type],
    };
    const previous = previousPeriod(filter.from, filter.to);
    const previousFilter = { ...filter, ...previous };
    const [months, customers, items, previousMonths, taxes, simples] =
      await Promise.all([
        this.repository.months(tenantId, environment, filter),
        this.repository.customers(
          tenantId,
          environment,
          filter,
          MAX_REPORT_ROWS + 1,
        ),
        this.repository.items(
          tenantId,
          environment,
          filter,
          MAX_REPORT_ROWS + 1,
        ),
        this.repository.months(tenantId, environment, previousFilter),
        this.repository.taxes(tenantId, environment, filter),
        this.simples(tenantId, environment, filter, {
          service: input.serviceAnnex ?? 'III',
          product: input.productAnnex ?? 'I',
        }),
      ]);
    const byMonth = new Map<string, RevenueMonth>();
    const totals = sumTotals(months);
    for (const row of months) {
      const month = byMonth.get(row.month) ?? {
        month: row.month,
        count: 0,
        amountCents: 0,
        byType: emptyByType(),
      };
      month.count += row.count;
      month.amountCents += row.amountCents;
      month.byType[row.type] = {
        count: row.count,
        amountCents: row.amountCents,
      };
      byMonth.set(row.month, month);
    }
    return {
      from: filter.from,
      to: filter.to,
      timezone: 'America/Sao_Paulo',
      companyId: filter.companyId,
      type,
      totals,
      byMonth: [...byMonth.values()],
      byCustomer: customers.slice(0, MAX_REPORT_ROWS),
      byItem: items.slice(0, MAX_REPORT_ROWS),
      truncated:
        customers.length > MAX_REPORT_ROWS || items.length > MAX_REPORT_ROWS,
      previous: { ...previous, totals: sumTotals(previousMonths) },
      taxes,
      simples,
    };
  }

  /**
   * The DAS estimate for each calendar month the period touches (the Simples is worked out per
   * whole month, on all the revenue, whatever the type filter), for one company in the Simples
   * Nacional: services at the chosen annex (III, IV or V), goods at annex I (commerce) or II
   * (industry), with the RBT12 taken from the notes the company issued here in the 12 months
   * before each month.
   */
  private async simples(
    tenantId: string,
    environment: string,
    filter: RevenueReportFilter,
    annexes: { service: ServiceAnnex; product: ProductAnnex },
  ): Promise<SimplesReport> {
    if (!filter.companyId)
      return { available: false, reason: 'company_required' };
    const regime = await this.repository.companyRegime(
      tenantId,
      filter.companyId,
    );
    if (regime === 'MEI') return { available: false, reason: 'mei' };
    if (regime !== 'SIMPLES_NACIONAL')
      return { available: false, reason: 'not_simples' };
    const firstMonth = filter.from.slice(0, 7);
    const lastMonth = filter.to.slice(0, 7);
    const rows = await this.repository.months(tenantId, environment, {
      from: `${addMonths(firstMonth, -12)}-01`,
      to: lastDayOf(lastMonth),
      companyId: filter.companyId,
      types: [...REPORT_TYPES],
    });
    const revenue = new Map<string, { service: number; product: number }>();
    for (const row of rows) {
      const month = revenue.get(row.month) ?? { service: 0, product: 0 };
      if (row.type === 'nfse') month.service += row.amountCents;
      else month.product += row.amountCents;
      revenue.set(row.month, month);
    }
    const months: SimplesMonthEstimate[] = [];
    for (
      let month = firstMonth;
      month <= lastMonth;
      month = addMonths(month, 1)
    ) {
      let rbt12Cents = 0;
      let monthsWithRevenue = 0;
      for (let back = 1; back <= 12; back++) {
        const past = revenue.get(addMonths(month, -back));
        if (!past) continue;
        rbt12Cents += past.service + past.product;
        monthsWithRevenue++;
      }
      const current = revenue.get(month) ?? { service: 0, product: 0 };
      months.push(
        estimateMonth(
          {
            month,
            serviceCents: current.service,
            productCents: current.product,
            rbt12Cents,
            monthsWithRevenue,
          },
          annexes,
        ),
      );
    }
    return {
      available: true,
      serviceAnnex: annexes.service,
      productAnnex: annexes.product,
      months,
      estimateCents: months.reduce((sum, m) => sum + m.estimateCents, 0),
      aboveCeiling: months.some(
        (m) => m.rbt12UsedCents > SIMPLES_CEILING_CENTS,
      ),
    };
  }
}
