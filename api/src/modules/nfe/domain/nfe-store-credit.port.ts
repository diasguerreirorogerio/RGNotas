import type { NfeDocumentProps } from './nfe-document';
import type { NfeStatus } from './nfe-status';

/** Payment means "crédito loja" (`tPag` 05): the sale on credit, the fiado of the counter. */
export const STORE_CREDIT_TPAG = '05';
/** Days to pay a fiado sale when the customer has none of their own. */
export const DEFAULT_CREDIT_DAYS = 30;

/** What the note sold on store credit, in cents (0 when nothing). */
export function storeCreditCents(
  document: Pick<NfeDocumentProps, 'payment'>,
): number {
  return document.payment.payments
    .filter((payment) => payment.tPag === STORE_CREDIT_TPAG)
    .reduce(
      (sum, payment) => sum + Math.round(Number(payment.amount) * 100),
      0,
    );
}

/** YYYY-MM-DD plus whole days (calendar days, no time zone involved). */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Fiado: an authorized (or off-line) NF-e or NFC-e paid with crédito loja becomes an open receivable
 * of the customer it names; a cancelled or refused one cancels it while still open. Runs inside the
 * transition's transaction and must never undo a fiscal fact.
 */
export abstract class NfeStoreCreditPort {
  abstract settle(document: NfeDocumentProps, to: NfeStatus): Promise<void>;
}
