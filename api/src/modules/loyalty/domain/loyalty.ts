import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

/** Cashback de fidelidade of one company: a share of each identified sale goes back to the customer as balance. */
export interface LoyaltyProgram {
  companyId: string;
  active: boolean;
  /** Percent of the note's total, decimal text with two places (`"2.00"`). */
  cashbackPercent: string;
  updatedAt: Date | null;
}

export interface LoyaltyScope {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
}

export type LoyaltyEntryKind = 'earn' | 'redeem' | 'adjust';

export interface LoyaltyEntry {
  id: string;
  kind: LoyaltyEntryKind;
  /** Positive when earned, negative when used. */
  amountCents: number;
  nfeDocumentId: string | null;
  /** Series/number of the note, when there is one. */
  note: { number: number | null; series: number | null; status: string } | null;
  /** False when the note was cancelled, rejected or discarded: the entry no longer counts. */
  counts: boolean;
  description: string | null;
  createdAt: Date;
}

export interface LoyaltyCustomer {
  taxId: string;
  balanceCents: number;
  entries: LoyaltyEntry[];
}

/** What a note needs to earn or pay with cashback: its customer and total. */
export interface LoyaltyNote {
  id: string;
  taxId: string | null;
  /** vNF in cents. */
  totalCents: number;
  /** vDesc in cents: the cashback used never exceeds the discount on the note. */
  discountCents: number;
  status: string;
}

/** Notes whose entries stop counting: the sale did not happen. */
export const VOID_NOTE_STATUSES = [
  'rejected',
  'denied',
  'cancelled',
  'discarded',
] as const;

export const CASHBACK_MAX_PERCENT = 50;

/** total × percent ÷ 100 in exact integers, half up to the cent. */
export function cashbackOf(totalCents: number, percent: string): number {
  const [whole, fraction = ''] = percent.trim().split('.');
  const hundredths =
    BigInt(whole || '0') * 100n + BigInt(`${fraction}00`.slice(0, 2));
  return Number((BigInt(totalCents) * hundredths + 5000n) / 10000n);
}

/** CPF or CNPJ (alphanumeric allowed), upper case, without punctuation; null when it is neither. */
export function normalizeTaxId(raw: string): string | null {
  const value = raw.replace(/[.\-/\s]/g, '').toUpperCase();
  return /^\d{11}$/.test(value) || /^[0-9A-Z]{12}\d{2}$/.test(value)
    ? value
    : null;
}

export type RedeemResult =
  | { ok: true; balanceCents: number }
  | {
      ok: false;
      reason:
        | 'note_not_found'
        | 'no_customer'
        | 'insufficient'
        | 'over_discount'
        | 'inactive';
    };

export abstract class LoyaltyRepository {
  abstract program(scope: LoyaltyScope): Promise<LoyaltyProgram>;
  abstract saveProgram(
    scope: LoyaltyScope,
    input: { active: boolean; cashbackPercent: string },
  ): Promise<LoyaltyProgram>;
  abstract customer(
    scope: LoyaltyScope,
    taxId: string,
  ): Promise<LoyaltyCustomer>;
  /** The note of this company and environment, or null. */
  abstract note(
    scope: LoyaltyScope,
    nfeDocumentId: string,
  ): Promise<LoyaltyNote | null>;
  /**
   * Records the cashback of a note once (a second call for the same note changes nothing).
   * Returns the cents earned, 0 when nothing was recorded now.
   */
  abstract earn(
    scope: LoyaltyScope,
    note: LoyaltyNote,
    amountCents: number,
  ): Promise<number>;
  /**
   * Uses balance on a note, at most once per note, under a lock per customer so two counters cannot spend
   * the same balance. Checks the balance inside the lock.
   */
  abstract redeem(
    scope: LoyaltyScope,
    note: LoyaltyNote & { taxId: string },
    amountCents: number,
  ): Promise<RedeemResult>;
}
