/** Fiado no balcão: a saved customer's credit, as the API returns it (amounts in cents). */
export interface StoreCreditAccount {
  taxId: string;
  name: string;
  /** Null = no fiado for this customer. */
  limitCents: number | null;
  /** Days to pay a sale; null = 30. */
  days: number | null;
  openCents: number;
  overdueCents: number;
  availableCents: number | null;
}

export interface StoreCreditDebt {
  receivableId: string;
  documentType: "nfe" | "nfce";
  documentId: string;
  documentNumber: string | null;
  amountCents: number;
  dueDate: string;
  createdAt: string;
}

export type StoreCreditDetail = StoreCreditAccount & { debts: StoreCreditDebt[] };

/** Payment means "crédito loja" (`tPag` 05). */
export const STORE_CREDIT = "05" as const;
export const DEFAULT_CREDIT_DAYS = 30;

/**
 * Whether the counter may sell `totalCents` on credit to this customer:
 * `pick` no customer yet, `loading`, `unknown` the customer was never saved, `off` no limit set,
 * `over` the sale passes the limit, `ok` it fits.
 */
export type CreditState =
  | { kind: "pick" }
  | { kind: "loading" }
  | { kind: "unknown" }
  | { kind: "off" }
  | { kind: "over"; account: StoreCreditAccount; excessCents: number }
  | { kind: "ok"; account: StoreCreditAccount };

export function creditState(taxId: string, account: StoreCreditAccount | null | undefined, totalCents: number): CreditState {
  if (!taxId) return { kind: "pick" };
  if (account === undefined) return { kind: "loading" };
  if (account === null) return { kind: "unknown" };
  if (account.limitCents === null) return { kind: "off" };
  const excess = account.openCents + totalCents - account.limitCents;
  return excess > 0 ? { kind: "over", account, excessCents: excess } : { kind: "ok", account };
}

/** "1.234,56" or "1234.56" in reais as cents; null when blank, NaN when not a number. */
export function parseReaisToCents(text: string): number | null {
  const raw = text.trim();
  if (raw === "") return null;
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  return Math.round(Number(normalized) * 100);
}
