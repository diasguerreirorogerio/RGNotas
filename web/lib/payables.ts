/** `"123.45"` (the API's decimal text) to cents. */
export const amountCents = (amount: string): number =>
  Math.round(Number(amount) * 100);

/** "1.234,56", "1234.56", "1234,56" or "R$ 12" to a number with two places; null when it isn't a positive amount. */
export function parseAmount(text: string): number | null {
  const clean = text.trim().replace(/\s|R\$/g, "");
  const normal = clean.includes(",")
    ? clean.replace(/\./g, "").replace(",", ".")
    : clean;
  if (!/^\d+(\.\d{1,2})?$/.test(normal)) return null;
  const value = Number(normal);
  return value > 0 ? value : null;
}
