import { query, request, unwrap } from "@/lib/api";
import { buildXlsx, type XlsxCell } from "@/lib/xlsx";

export type ReportNoteType = "nfse" | "nfe" | "nfce";
export type ReportTypeFilter = ReportNoteType | "all";
export interface ReportAmount { count: number; amountCents: number }
export interface RevenueReport {
  from: string;
  to: string;
  timezone: string;
  companyId: string | null;
  type: ReportTypeFilter;
  totals: ReportAmount & { byType: Record<ReportNoteType, ReportAmount> };
  byMonth: Array<ReportAmount & { month: string; byType: Record<ReportNoteType, ReportAmount> }>;
  byCustomer: Array<ReportAmount & { taxId: string | null; name: string | null }>;
  byItem: Array<ReportAmount & { kind: "service" | "product"; code: string | null; description: string | null; quantity: number }>;
  truncated: boolean;
  /** The same totals for the period just before (whole months compare with whole months). */
  previous: { from: string; to: string; totals: ReportAmount & { byType: Record<ReportNoteType, ReportAmount> } };
  taxes: ReportTaxes;
  simples: SimplesReport;
}
export interface ReportTaxes {
  nfse: { issCents: number; issWithheldCents: number; federalWithheldCents: number; notesWithoutCalculation: number };
  products: { approximateTaxesCents: number; simplesCreditCents: number };
}
export type ServiceAnnex = "III" | "IV" | "V";
export type ProductAnnex = "I" | "II";
export const SERVICE_ANNEXES: ServiceAnnex[] = ["III", "IV", "V"];
export const PRODUCT_ANNEXES: ProductAnnex[] = ["I", "II"];
export interface SimplesMonth {
  month: string; serviceCents: number; productCents: number; rbt12Cents: number; monthsWithRevenue: number;
  rbt12UsedCents: number; serviceRate: number; productRate: number; estimateCents: number;
}
export type SimplesReport =
  | { available: true; serviceAnnex: ServiceAnnex; productAnnex: ProductAnnex; months: SimplesMonth[]; estimateCents: number; aboveCeiling: boolean }
  | { available: false; reason: "company_required" | "mei" | "not_simples" };
export interface RevenueReportParams {
  from: string; to: string; companyId?: string | null; type?: ReportTypeFilter;
  serviceAnnex?: ServiceAnnex; productAnnex?: ProductAnnex;
}

/** Change against the previous period, as a fraction; null when there was nothing before. */
export function growth(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return (current - previous) / previous;
}

export const reports = {
  revenue: async (params: RevenueReportParams, signal?: AbortSignal) =>
    unwrap(await request<{ data: RevenueReport }>(`/reports/revenue${query({ from: params.from, to: params.to, companyId: params.companyId || undefined, type: params.type && params.type !== "all" ? params.type : undefined, serviceAnnex: params.companyId ? params.serviceAnnex : undefined, productAnnex: params.companyId ? params.productAnnex : undefined })}`, { signal })),
};

/** The column titles of each table, in the dashboard's language. */
export interface ReportLabels {
  month: string; customer: string; taxId: string; kind: string; code: string; description: string;
  quantity: string; notes: string; amount: string; service: string; product: string; anonymous: string;
  nfse: string; nfe: string; nfce: string; byMonth: string; byCustomer: string; byItem: string;
  taxes: string; tax: string; iss: string; issWithheld: string; federalWithheld: string; approximateTaxes: string;
  simplesCredit: string; rbt12: string; serviceRate: string; productRate: string; simplesEstimate: string;
}

const reais = (cents: number) => Math.round(cents) / 100;

/** The three tables as rows (header first): amounts in reais as numbers, so a spreadsheet can add them. */
export function reportTables(report: RevenueReport, l: ReportLabels): Record<"byMonth" | "byCustomer" | "byItem" | "taxes", XlsxCell[][]> {
  const tx = report.taxes;
  const percent = (rate: number) => Math.round(rate * 1e6) / 1e4;
  return {
    taxes: [
      [l.tax, l.amount],
      [l.iss, reais(tx.nfse.issCents)],
      [l.issWithheld, reais(tx.nfse.issWithheldCents)],
      [l.federalWithheld, reais(tx.nfse.federalWithheldCents)],
      [l.approximateTaxes, reais(tx.products.approximateTaxesCents)],
      [l.simplesCredit, reais(tx.products.simplesCreditCents)],
      ...(report.simples.available
        ? [
            [],
            [l.month, `${l.service} (${l.amount})`, `${l.product} (${l.amount})`, l.rbt12, `${l.serviceRate} (%)`, `${l.productRate} (%)`, l.simplesEstimate],
            ...report.simples.months.map((m) => [m.month, reais(m.serviceCents), reais(m.productCents), reais(m.rbt12UsedCents), percent(m.serviceRate), percent(m.productRate), reais(m.estimateCents)]),
          ]
        : []),
    ],
    byMonth: [
      [l.month, l.notes, l.amount, `${l.nfse} (${l.amount})`, `${l.nfe} (${l.amount})`, `${l.nfce} (${l.amount})`],
      ...report.byMonth.map((m) => [m.month, m.count, reais(m.amountCents), reais(m.byType.nfse.amountCents), reais(m.byType.nfe.amountCents), reais(m.byType.nfce.amountCents)]),
    ],
    byCustomer: [
      [l.customer, l.taxId, l.notes, l.amount],
      ...report.byCustomer.map((c) => [c.name ?? (c.taxId ? "" : l.anonymous), c.taxId ?? "", c.count, reais(c.amountCents)]),
    ],
    byItem: [
      [l.kind, l.code, l.description, l.quantity, l.notes, l.amount],
      ...report.byItem.map((i) => [i.kind === "service" ? l.service : l.product, i.code ?? "", i.description ?? "", i.quantity, i.count, reais(i.amountCents)]),
    ],
  };
}

/** Excel and Sheets run a cell that starts with these as a formula: keep it text. */
const FORMULA_START = /^[=+\-@\t\r]/;

function csvCell(value: XlsxCell): string {
  if (value === null) return "";
  // pt-BR spreadsheets read "1234,56" as a number.
  if (typeof value === "number") return String(value).replace(".", ",");
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",;\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One table as CSV, `;` separated with a BOM (opens straight in Excel pt-BR). */
export function tableCsv(rows: XlsxCell[][]): string {
  return `﻿${rows.map((row) => row.map(csvCell).join(";")).join("\r\n")}\r\n`;
}

/** The whole report as one workbook: a sheet per table. */
export function reportXlsx(report: RevenueReport, labels: ReportLabels): Uint8Array {
  const tables = reportTables(report, labels);
  return buildXlsx([
    { name: labels.byMonth, rows: tables.byMonth },
    { name: labels.byCustomer, rows: tables.byCustomer },
    { name: labels.byItem, rows: tables.byItem },
    { name: labels.taxes, rows: tables.taxes },
  ]);
}
