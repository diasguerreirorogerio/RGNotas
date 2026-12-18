import { idPath, request, unwrap } from "./api";
import type { NfceCashClosing } from "./nfe";

type Envelope<T> = { data: T };

export type CashMovementKind = "withdrawal" | "supply";

export interface CashSession {
  id: string;
  companyId: string;
  operatorId: string;
  operatorName: string;
  openedAt: string;
  openingFloat: string;
  closedAt: string | null;
  closedByName: string | null;
  countedCash: string | null;
  expectedCash: string | null;
  note: string | null;
}

export interface CashMovement { id: string; kind: CashMovementKind; amount: string; note: string | null; userName: string; createdAt: string }

export interface CashSessionTotals { openingFloat: string; supplies: string; withdrawals: string; salesCash: string; expectedCash: string }

export type CashSales = Omit<NfceCashClosing, "companyId" | "date" | "generatedAt">;

export interface CashSessionDetail extends CashSession {
  movements: CashMovement[];
  sales: CashSales;
  totals: CashSessionTotals;
  /** Counted minus expected once closed; negative is missing money. */
  difference: string | null;
}

const base = (companyId: string) => `/companies/${idPath(companyId)}/cash-sessions`;
const post = (data: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(data) });
/** 1234.5 → "1234.50", what the API takes. */
export const amountText = (value: number) => value.toFixed(2);

export const cashSessions = {
  list: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<CashSession[]>>(base(companyId), { signal })),
  current: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<CashSessionDetail | null>>(`${base(companyId)}/current`, { signal })),
  detail: async (companyId: string, id: string, signal?: AbortSignal) => unwrap(await request<Envelope<CashSessionDetail>>(`${base(companyId)}/${idPath(id)}`, { signal })),
  open: async (companyId: string, openingFloat: number) => unwrap(await request<Envelope<CashSessionDetail>>(base(companyId), post({ openingFloat: amountText(openingFloat) }))),
  move: async (companyId: string, id: string, kind: CashMovementKind, amount: number, note?: string) =>
    unwrap(await request<Envelope<CashMovement>>(`${base(companyId)}/${idPath(id)}/movements`, post({ kind, amount: amountText(amount), ...(note?.trim() ? { note: note.trim() } : {}) }))),
  /** Ties the NFC-e just issued to the open register. */
  attach: async (companyId: string, id: string, nfeDocumentId: string) => { await request<null>(`${base(companyId)}/${idPath(id)}/notes`, post({ nfeDocumentId })); },
  close: async (companyId: string, id: string, countedCash: number, note?: string) =>
    unwrap(await request<Envelope<CashSessionDetail>>(`${base(companyId)}/${idPath(id)}/close`, post({ countedCash: amountText(countedCash), ...(note?.trim() ? { note: note.trim() } : {}) }))),
};

/** Counted minus expected, as a number; null while open or nothing counted yet. */
export function cashDifference(expected: string, counted: number | null): number | null {
  if (counted === null) return null;
  return Math.round((counted - Number(expected)) * 100) / 100;
}
