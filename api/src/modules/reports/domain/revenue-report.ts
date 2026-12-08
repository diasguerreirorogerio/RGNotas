import type {
  ProductAnnex,
  ServiceAnnex,
  SimplesMonthEstimate,
} from './simples-estimate';

export const REPORT_TYPES = ['nfse', 'nfe', 'nfce'] as const;
export type ReportNoteType = (typeof REPORT_TYPES)[number];
export type ReportTypeFilter = ReportNoteType | 'all';

/** The longest period one report covers (two years, plus a leap day). */
export const MAX_REPORT_DAYS = 731;
/** Customers and services/products listed, largest first. */
export const MAX_REPORT_ROWS = 1000;

export interface RevenueReportFilter {
  /** First and last day, inclusive, in America/Sao_Paulo (YYYY-MM-DD). */
  from: string;
  to: string;
  companyId: string | null;
  types: ReportNoteType[];
}

export interface ReportAmount {
  count: number;
  amountCents: number;
}

export interface RevenueMonth extends ReportAmount {
  /** YYYY-MM. */
  month: string;
  byType: Record<ReportNoteType, ReportAmount>;
}

export interface RevenueCustomer extends ReportAmount {
  /** CPF/CNPJ; null for the consumers who gave none. */
  taxId: string | null;
  name: string | null;
}

export interface RevenueItem extends ReportAmount {
  /** A service (NFS-e) or a product (NF-e/NFC-e line). */
  kind: 'service' | 'product';
  code: string | null;
  description: string | null;
  /** Units sold (products); the number of notes for services. */
  quantity: number;
}

/** Taxes shown on the notes of the period (cents). */
export interface ReportTaxes {
  nfse: {
    /** ISS of the NFS-e (whoever pays it). */
    issCents: number;
    /** ISS withheld by the customers (taken from what they pay). */
    issWithheldCents: number;
    /** IRRF, PIS, COFINS, CSLL and INSS withheld by the customers. */
    federalWithheldCents: number;
    /** NFS-e without a stored calculation (older notes): not in the sums above. */
    notesWithoutCalculation: number;
  };
  products: {
    /** Approximate taxes printed on NF-e/NFC-e (Lei 12.741/2012, `vTotTrib`). */
    approximateTaxesCents: number;
    /** ICMS credit given to the customers (CSOSN 101, `vCredICMSSN`). */
    simplesCreditCents: number;
  };
}

/** The same report for the period of the same length just before. */
export interface ReportComparison {
  from: string;
  to: string;
  totals: ReportAmount & { byType: Record<ReportNoteType, ReportAmount> };
}

export type SimplesUnavailableReason =
  /** Choose one company: the RBT12 is per company. */
  | 'company_required'
  /** MEI pays a fixed DAS. */
  | 'mei'
  /** The company is not in the Simples Nacional. */
  | 'not_simples';

export type SimplesReport =
  | {
      available: true;
      serviceAnnex: ServiceAnnex;
      productAnnex: ProductAnnex;
      months: SimplesMonthEstimate[];
      estimateCents: number;
      /** Some month passed the R$ 4,8 mi ceiling in its 12 months. */
      aboveCeiling: boolean;
    }
  | { available: false; reason: SimplesUnavailableReason };

export interface RevenueReport {
  from: string;
  to: string;
  timezone: 'America/Sao_Paulo';
  companyId: string | null;
  type: ReportTypeFilter;
  totals: ReportAmount & { byType: Record<ReportNoteType, ReportAmount> };
  byMonth: RevenueMonth[];
  byCustomer: RevenueCustomer[];
  byItem: RevenueItem[];
  /** True when there were more customers or items than listed. */
  truncated: boolean;
  previous: ReportComparison;
  taxes: ReportTaxes;
  simples: SimplesReport;
}

export type CompanyRegime =
  | 'MEI'
  | 'SIMPLES_NACIONAL'
  | 'LUCRO_PRESUMIDO'
  | 'LUCRO_REAL'
  | 'OUTRO_REGIME'
  | 'UNKNOWN';

/**
 * The period to compare with: the same number of whole months before when the period is whole
 * calendar months (November → October, a year → the year before), otherwise the same number of
 * days ending the day before `from`.
 */
export function previousPeriod(
  from: string,
  to: string,
): { from: string; to: string } {
  const day = (at: number) => new Date(at).toISOString().slice(0, 10);
  const parse = (value: string) => Date.parse(`${value}T00:00:00Z`);
  const lastOfMonth = day(parse(to) + 86_400_000).endsWith('-01');
  if (from.endsWith('-01') && lastOfMonth) {
    const index = (value: string) =>
      Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
    const months = index(to) - index(from) + 1;
    const start = index(from) - months;
    const first = (i: number) =>
      `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`;
    return { from: first(start), to: day(parse(from) - 86_400_000) };
  }
  const start = parse(from);
  const days = Math.round((parse(to) - start) / 86_400_000) + 1;
  return {
    from: day(start - days * 86_400_000),
    to: day(start - 86_400_000),
  };
}

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function dayNumber(day: string): number | null {
  if (!ISO_DAY.test(day)) return null;
  const at = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day)
    return null;
  return at / DAY_MS;
}

/** Null when the period is fine; otherwise why it is not. */
export function periodProblem(from: string, to: string): string | null {
  const start = dayNumber(from);
  const end = dayNumber(to);
  if (start === null || end === null)
    return 'from and to must be dates (YYYY-MM-DD)';
  if (start > end) return 'from must not be after to';
  if (end - start + 1 > MAX_REPORT_DAYS)
    return `The period covers at most ${MAX_REPORT_DAYS} days`;
  return null;
}

/** The day after `day` (the exclusive end of the period). */
export function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export function emptyByType(): Record<ReportNoteType, ReportAmount> {
  return {
    nfse: { count: 0, amountCents: 0 },
    nfe: { count: 0, amountCents: 0 },
    nfce: { count: 0, amountCents: 0 },
  };
}

export abstract class IRevenueReportRepository {
  abstract months(
    tenantId: string,
    environment: string,
    filter: RevenueReportFilter,
  ): Promise<Array<{ month: string; type: ReportNoteType } & ReportAmount>>;
  abstract customers(
    tenantId: string,
    environment: string,
    filter: RevenueReportFilter,
    limit: number,
  ): Promise<RevenueCustomer[]>;
  abstract items(
    tenantId: string,
    environment: string,
    filter: RevenueReportFilter,
    limit: number,
  ): Promise<RevenueItem[]>;
  abstract taxes(
    tenantId: string,
    environment: string,
    filter: RevenueReportFilter,
  ): Promise<ReportTaxes>;
  /** The company's tax regime today; null when the company is not the account's. */
  abstract companyRegime(
    tenantId: string,
    companyId: string,
  ): Promise<CompanyRegime | null>;
}
