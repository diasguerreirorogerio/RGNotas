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
}
export interface RevenueReportParams { from: string; to: string; companyId?: string | null; type?: ReportTypeFilter }

export const reports = {
  revenue: async (params: RevenueReportParams, signal?: AbortSignal) =>
    unwrap(await request<{ data: RevenueReport }>(`/reports/revenue${query({ from: params.from, to: params.to, companyId: params.companyId || undefined, type: params.type && params.type !== "all" ? params.type : undefined })}`, { signal })),
};

/** The column titles of each table, in the dashboard's language. */
export interface ReportLabels {
  month: string; customer: string; taxId: string; kind: string; code: string; description: string;
  quantity: string; notes: string; amount: string; service: string; product: string; anonymous: string;
  nfse: string; nfe: string; nfce: string; byMonth: string; byCustomer: string; byItem: string;
}

const reais = (cents: number) => Math.round(cents) / 100;

/** The three tables as rows (header first): amounts in reais as numbers, so a spreadsheet can add them. */
export function reportTables(report: RevenueReport, l: ReportLabels): Record<"byMonth" | "byCustomer" | "byItem", XlsxCell[][]> {
  return {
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
  ]);
}
