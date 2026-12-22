/** The current month (`YYYY-MM`) in São Paulo time. */
export function thisMonth(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 7);
}

/** "2,5", "2.5" or "2,5%" to a commission rate from 0 to 100 with up to two places; null otherwise. */
export function parsePercent(text: string): number | null {
  const clean = text.trim().replace(/%$/, "").trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean);
  return value <= 100 ? value : null;
}
