import { plainToInstance } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
  validate,
} from 'class-validator';
import { DateTime } from 'luxon';
import type { AuthContext } from '@/modules/auth/auth-context';
import { executionEnvironment } from '@/modules/auth/execution-environment.guard';
import type { CompanyService } from '@/modules/company/application/company.service';
import type { RevenueReportService } from '@/modules/reports/application/revenue-report.service';
import type {
  ReportTypeFilter,
  RevenueReport,
} from '@/modules/reports/domain/revenue-report';
import {
  PRODUCT_ANNEXES,
  SERVICE_ANNEXES,
  type ProductAnnex,
  type ServiceAnnex,
} from '@/modules/reports/domain/simples-estimate';
import { invalidInput } from './tool-input-errors';

export const REPORT_PERIODS = [
  'this_month',
  'last_month',
  'last_12_months',
  'this_year',
  'last_year',
] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_ROWS = 20;

export const REVENUE_REPORT_TOOL = {
  name: 'revenue_report',
  description:
    'Revenue ("faturamento") of the authorized notes (NFS-e, NF-e and NFC-e; cancelled ones are left out) in a period, by issue date in America/Sao_Paulo, in the environment of the connection. Choose the period with `period` (this_month, the default; last_month; last_12_months; this_year; last_year) or with `from` and `to` (YYYY-MM-DD, at most 731 days). Optional company (company_id or tax_id) and note type. Returns totals { count, amountCents, byType }, byMonth, the largest customers (byCustomer) and services/products (byItem), the same totals for the period just before (previous), the taxes on the notes (taxes: ISS, ISS withheld and federal withholdings of the NFS-e; approximate taxes and Simples ICMS credit of the NF-e and NFC-e) and, for one company of the Simples Nacional, an estimate of the DAS per whole month (simples; service_annex III, IV or V and product_annex I or II choose the LC 123/2006 tables; the real DAS comes from the PGDAS-D). Every amount is an integer in cents of a real: divide by 100. Use it for "quanto faturei?", "quem são meus maiores clientes?" or "quanto vou pagar de DAS?".',
  inputSchema: {
    type: 'object',
    properties: {
      period: {
        type: 'string',
        enum: [...REPORT_PERIODS],
        default: 'this_month',
        description: 'Ignored when from and to are given.',
      },
      from: {
        type: 'string',
        description: 'First day, YYYY-MM-DD. Send it together with to.',
      },
      to: {
        type: 'string',
        description: 'Last day, YYYY-MM-DD, inclusive.',
      },
      company_id: {
        type: 'string',
        description: 'UUID of one company. Use this or tax_id; omit for all.',
      },
      tax_id: {
        type: 'string',
        description: 'CNPJ of one company (punctuation optional).',
      },
      type: {
        type: 'string',
        enum: ['all', 'nfse', 'nfe', 'nfce'],
        default: 'all',
      },
      service_annex: {
        type: 'string',
        enum: [...SERVICE_ANNEXES],
        default: 'III',
        description: 'Simples Nacional annex of the services (DAS estimate).',
      },
      product_annex: {
        type: 'string',
        enum: [...PRODUCT_ANNEXES],
        default: 'I',
        description:
          'Simples Nacional annex of the goods: I commerce, II industry.',
      },
      rows: {
        type: 'integer',
        minimum: 1,
        maximum: 100,
        default: DEFAULT_ROWS,
        description:
          'How many customers and services/products to return, largest first.',
      },
    },
  },
} as const;

class RevenueReportInput {
  @IsOptional() @IsIn(REPORT_PERIODS) period?: ReportPeriod;

  @ValidateIf((o: RevenueReportInput) => o.to !== undefined)
  @IsString()
  @Matches(DAY, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ValidateIf((o: RevenueReportInput) => o.from !== undefined)
  @IsString()
  @Matches(DAY, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @IsOptional() @IsUUID() company_id?: string;
  @IsOptional() @IsString() tax_id?: string;
  @IsOptional() @IsIn(['all', 'nfse', 'nfe', 'nfce']) type?: ReportTypeFilter;
  @IsOptional() @IsIn(SERVICE_ANNEXES) service_annex?: ServiceAnnex;
  @IsOptional() @IsIn(PRODUCT_ANNEXES) product_annex?: ProductAnnex;
  @IsOptional() @IsInt() @Min(1) @Max(100) rows?: number;
}

/** The first and last day of a named period, in America/Sao_Paulo. */
export function periodRange(
  period: ReportPeriod,
  now: Date = new Date(),
): { from: string; to: string } {
  const today = DateTime.fromJSDate(now, { zone: 'America/Sao_Paulo' });
  const day = (value: DateTime) => value.toISODate()!;
  switch (period) {
    case 'last_month': {
      const month = today.minus({ months: 1 });
      return {
        from: day(month.startOf('month')),
        to: day(month.endOf('month')),
      };
    }
    case 'last_12_months':
      return {
        from: day(today.minus({ months: 11 }).startOf('month')),
        to: day(today),
      };
    case 'this_year':
      return { from: day(today.startOf('year')), to: day(today) };
    case 'last_year': {
      const year = today.minus({ years: 1 });
      return { from: day(year.startOf('year')), to: day(year.endOf('year')) };
    }
    default:
      return { from: day(today.startOf('month')), to: day(today) };
  }
}

export function createRevenueReportHandler(
  companies: Pick<CompanyService, 'findById' | 'findByTaxId'>,
  reports: Pick<RevenueReportService, 'revenue'>,
  clock: () => Date = () => new Date(),
) {
  return async function revenueReportHandler(
    rawParams: unknown,
    ctx: AuthContext,
  ): Promise<RevenueReport> {
    const params = plainToInstance(
      RevenueReportInput,
      (rawParams ?? {}) as Record<string, unknown>,
    );
    const errors = await validate(params);
    if (errors.length > 0) throw invalidInput(errors);
    const environment = executionEnvironment(ctx);
    const range =
      params.from && params.to
        ? { from: params.from, to: params.to }
        : periodRange(params.period ?? 'this_month', clock());
    // A company of another workspace or environment answers not found, never an empty report.
    const companyId = params.company_id
      ? (
          await companies.findById(
            params.company_id,
            ctx.activeTenantId,
            environment,
          )
        ).id
      : params.tax_id
        ? (
            await companies.findByTaxId(
              params.tax_id,
              ctx.activeTenantId,
              environment,
            )
          ).id
        : null;
    const report = await reports.revenue(ctx.activeTenantId, environment, {
      ...range,
      companyId,
      type: params.type ?? 'all',
      serviceAnnex: params.service_annex,
      productAnnex: params.product_annex,
    });
    const rows = params.rows ?? DEFAULT_ROWS;
    return {
      ...report,
      byCustomer: report.byCustomer.slice(0, rows),
      byItem: report.byItem.slice(0, rows),
      truncated:
        report.truncated ||
        report.byCustomer.length > rows ||
        report.byItem.length > rows,
    };
  };
}
