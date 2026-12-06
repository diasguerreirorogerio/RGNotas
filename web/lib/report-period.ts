/** Today in São Paulo (YYYY-MM-DD): the reports count days in that time zone. */
export function brtToday(now = new Date()): string {
  return new Date(now.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
}

export type PeriodPreset = "thisMonth" | "lastMonth" | "thisYear" | "lastYear" | "last12Months" | "custom";
export const PERIOD_PRESETS: PeriodPreset[] = ["thisMonth", "lastMonth", "last12Months", "thisYear", "lastYear", "custom"];

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The first and last day of a preset, counted from `today` (YYYY-MM-DD). */
export function presetRange(preset: Exclude<PeriodPreset, "custom">, today: string): { from: string; to: string } {
  const [year, month] = today.split("-").map(Number);
  switch (preset) {
    case "thisMonth": return { from: `${year}-${pad(month)}-01`, to: today };
    case "lastMonth": {
      const y = month === 1 ? year - 1 : year;
      const m = month === 1 ? 12 : month - 1;
      return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}` };
    }
    case "thisYear": return { from: `${year}-01-01`, to: today };
    case "lastYear": return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
    case "last12Months": {
      const m = month === 12 ? 1 : month + 1;
      const y = month === 12 ? year : year - 1;
      return { from: `${y}-${pad(m)}-01`, to: today };
    }
  }
}
