/** Cashback de fidelidade of one company. */
export interface LoyaltyProgram { companyId: string; active: boolean; cashbackPercent: string; updatedAt: string | null }
export interface LoyaltyEntry { id: string; kind: "earn" | "redeem" | "adjust"; amountCents: number; nfeDocumentId: string | null; note: { number: number | null; series: number | null; status: string } | null; counts: boolean; description: string | null; createdAt: string }
export interface LoyaltySummary { openBalanceCents: number; customersWithBalance: number; period: { from: string; to: string }; earnedCents: number; redeemedCents: number; adjustedCents: number }

/** A money amount typed with comma or dot ("12,50", "12.5", "1.234,56") in cents, or null; at most R$ 10.000,00. */
export function parseAdjustCents(text: string): number | null {
  const clean = text.trim().replace(/\s|R\$/g, "");
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(clean)) return null;
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean;
  const cents = Math.round(Number(normalized) * 100);
  return cents > 0 && cents <= 1_000_000 ? cents : null;
}

/** The current month in São Paulo, `YYYY-MM`. */
export function currentMonth(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now).slice(0, 7);
}

export interface LoyaltyCustomer { taxId: string; balanceCents: number; entries: LoyaltyEntry[]; program: LoyaltyProgram }

const cents = (value: number) => Math.round(value * 100);

/** "2", "2,5" or "2,5%" to a cashback rate from 0 to 50 with up to two places; null otherwise. */
export function parseCashbackPercent(text: string): number | null {
  const clean = text.trim().replace(/%$/, "").trim().replace(",", ".");
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean);
  return value <= 50 ? value : null;
}

/** What the customer earns on a sale of `totalCents`: the API's rule, half up to the cent. */
export function cashbackFor(totalCents: number, percent: string | number): number {
  const hundredths = Math.round(Number(percent) * 100);
  return Math.floor((totalCents * hundredths + 5000) / 10000);
}

/** The most of the balance a sale can take: the note keeps at least one cent (the SEFAZ refuses a NFC-e of zero). */
export function usableCashback(balanceCents: number, totalCents: number): number {
  return Math.max(0, Math.min(balanceCents, totalCents - 1));
}

/**
 * The discount spread over the lines in proportion to their amounts, in exact cents: the remainder goes to the
 * largest lines so the sum is exactly `discountCents`, and no line is discounted above its own amount.
 */
export function spreadDiscount(cart: { quantity: number; unitPrice: number }[], discountCents: number): number[] {
  // The line amount as the NFC-e computes it (see lineAmount in pos.ts).
  const amounts = cart.map((line) => cents(line.quantity * line.unitPrice));
  const total = amounts.reduce((sum, value) => sum + value, 0);
  if (discountCents <= 0 || total <= 0) return amounts.map(() => 0);
  const wanted = Math.min(discountCents, total);
  const shares = amounts.map((amount) => Math.floor((amount * wanted) / total));
  let rest = wanted - shares.reduce((sum, value) => sum + value, 0);
  const order = amounts.map((amount, index) => ({ amount, index })).sort((a, b) => b.amount - a.amount || a.index - b.index);
  for (let i = 0; rest > 0; i = (i + 1) % order.length) {
    const { index, amount } = order[i];
    if (shares[index] < amount) { shares[index] += 1; rest -= 1; }
  }
  return shares;
}
