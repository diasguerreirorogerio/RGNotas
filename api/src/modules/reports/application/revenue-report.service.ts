import { BadRequestException, Injectable } from '@nestjs/common';
import {
  emptyByType,
  IRevenueReportRepository,
  MAX_REPORT_ROWS,
  periodProblem,
  REPORT_TYPES,
  type ReportTypeFilter,
  type RevenueMonth,
  type RevenueReport,
  type RevenueReportFilter,
} from '../domain/revenue-report';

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
    const [months, customers, items] = await Promise.all([
      this.repository.months(tenantId, environment, filter),
      this.repository.customers(
        tenantId,
        environment,
        filter,
        MAX_REPORT_ROWS + 1,
      ),
      this.repository.items(tenantId, environment, filter, MAX_REPORT_ROWS + 1),
    ]);
    const byMonth = new Map<string, RevenueMonth>();
    const totals = { count: 0, amountCents: 0, byType: emptyByType() };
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
      totals.count += row.count;
      totals.amountCents += row.amountCents;
      totals.byType[row.type].count += row.count;
      totals.byType[row.type].amountCents += row.amountCents;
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
    };
  }
}
