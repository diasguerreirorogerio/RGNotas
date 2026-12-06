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
}
