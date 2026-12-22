/** The monthly report of gross revenue of a MEI, as the API answers it (money in cents). */
export type MeiActivity = "commerce" | "industry" | "services";
export const MEI_ACTIVITIES: readonly MeiActivity[] = ["commerce", "industry", "services"];
export type MeiActivityCents = Record<MeiActivity, number>;
export interface MeiReportMonth { month: number; withNote: MeiActivityCents; withoutNote: MeiActivityCents; total: number }
export interface MeiReport {
  year: number;
  months: MeiReportMonth[];
  totals: { withNote: MeiActivityCents; withoutNote: MeiActivityCents; total: number };
  company: { id: string; legalName: string; taxId: string };
  isMei: boolean;
  live: boolean;
}

/** Reais as typed ("1.234,56", "10,5" or "10.5"); empty is zero. */
export function reaisOf(value: string): number {
  const text = value.trim();
  if (!text) return 0;
  const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text;
  const number = Number(normalized);
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) / 100 : NaN;
}

/** Cents as the text of a money field ("1.234,56"); zero is empty, so a blank field means "nothing". */
export function centsToField(cents: number): string {
  if (!cents) return "";
  return (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const sum = (a: MeiActivityCents) => a.commerce + a.industry + a.services;
/** Total of one activity in a month, with and without a note. */
export const activityTotal = (month: Pick<MeiReportMonth, "withNote" | "withoutNote">, activity: MeiActivity) => month.withNote[activity] + month.withoutNote[activity];
export const withNoteTotal = (month: Pick<MeiReportMonth, "withNote">) => sum(month.withNote);
export const withoutNoteTotal = (month: Pick<MeiReportMonth, "withoutNote">) => sum(month.withoutNote);
