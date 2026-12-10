import type { NfeDocumentProps } from './nfe-document';
import type { NfeStatus } from './nfe-status';

/** Statuses at which the goods left: the stock goes down once. */
export const STOCK_OUT_STATUSES: ReadonlySet<NfeStatus> = new Set([
  'authorized',
  'contingency_pending',
]);
/** Statuses at which a note that took goods out gives them back. */
export const STOCK_BACK_STATUSES: ReadonlySet<NfeStatus> = new Set([
  'cancelled',
  'rejected',
  'denied',
  'discarded',
]);

/**
 * Stock of the saved products: an authorized (or off-line) NF-e or NFC-e takes its items out, and a
 * cancelled or refused one gives back what it took. Runs inside the transition's transaction and
 * must never undo a fiscal fact.
 */
export abstract class NfeStockPort {
  abstract settle(document: NfeDocumentProps, to: NfeStatus): Promise<void>;
}
