import { Decimal } from '@/shared/types/money';
import type { NfePaymentSnapshot } from './nfe-document';
import type { NfeStatus } from './nfe-status';

/** One NFC-e of the day, as the cash closing reads it. */
export interface CashDayNote {
  status: NfeStatus;
  /** vNF as stored, "123.45". */
  total: string;
  payment: NfePaymentSnapshot | null;
  number: number | null;
}

export interface CashDayMeans {
  /** `tPag`: 01 cash, 03 credit, 04 debit, 17 Pix... */
  tPag: string;
  /** Notes that used it. */
  count: number;
  /** What was paid with it; for cash, what was handed over (the change is apart). */
  amount: string;
}

export interface CashDaySummary {
  /** Authorized and issued off-line (still to be sent): what the register sold. */
  sold: { count: number; total: string };
  /** Of the sold ones, the off-line notes the SEFAZ has not authorized yet. */
  offline: { count: number; total: string };
  byMeans: CashDayMeans[];
  /** Change given back (`vTroco`). */
  change: string;
  /** Cash that stays in the drawer: cash received minus change. */
  cashInDrawer: string;
  cancelled: { count: number; total: string };
  /** Still being issued (queued, processing, retry, reconciliation, manual review). */
  pending: { count: number; total: string };
  /** Refused by the SEFAZ or discarded: no sale. */
  notIssued: number;
  /** Lowest and highest number among the sold notes. */
  firstNumber: number | null;
  lastNumber: number | null;
}

const SOLD: readonly NfeStatus[] = ['authorized', 'contingency_pending'];
const CANCELLED: readonly NfeStatus[] = ['cancelled', 'cancelling'];
const NOT_ISSUED: readonly NfeStatus[] = ['rejected', 'denied', 'discarded'];
const CASH = '01';

const money = (value: Decimal) => value.toFixed(2);

/** The cash closing of a day: what was sold, by payment means, and what was cancelled or is still pending. */
export function summarizeCashDay(notes: CashDayNote[]): CashDaySummary {
  let soldCount = 0;
  let soldTotal = new Decimal(0);
  let offlineCount = 0;
  let offlineTotal = new Decimal(0);
  let cancelledCount = 0;
  let cancelledTotal = new Decimal(0);
  let pendingCount = 0;
  let pendingTotal = new Decimal(0);
  let notIssued = 0;
  let change = new Decimal(0);
  let first: number | null = null;
  let last: number | null = null;
  const means = new Map<string, { count: number; amount: Decimal }>();

  for (const note of notes) {
    const total = new Decimal(note.total || 0);
    if (SOLD.includes(note.status)) {
      soldCount += 1;
      soldTotal = soldTotal.plus(total);
      if (note.status === 'contingency_pending') {
        offlineCount += 1;
        offlineTotal = offlineTotal.plus(total);
      }
      if (note.number !== null) {
        first = first === null ? note.number : Math.min(first, note.number);
        last = last === null ? note.number : Math.max(last, note.number);
      }
      const seen = new Set<string>();
      for (const payment of note.payment?.payments ?? []) {
        const entry = means.get(payment.tPag) ?? {
          count: 0,
          amount: new Decimal(0),
        };
        entry.amount = entry.amount.plus(new Decimal(payment.amount || 0));
        if (!seen.has(payment.tPag)) entry.count += 1;
        seen.add(payment.tPag);
        means.set(payment.tPag, entry);
      }
      change = change.plus(new Decimal(note.payment?.change || 0));
    } else if (CANCELLED.includes(note.status)) {
      cancelledCount += 1;
      cancelledTotal = cancelledTotal.plus(total);
    } else if (NOT_ISSUED.includes(note.status)) {
      notIssued += 1;
    } else {
      pendingCount += 1;
      pendingTotal = pendingTotal.plus(total);
    }
  }

  const cashReceived = means.get(CASH)?.amount ?? new Decimal(0);
  return {
    sold: { count: soldCount, total: money(soldTotal) },
    offline: { count: offlineCount, total: money(offlineTotal) },
    byMeans: [...means.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([tPag, entry]) => ({
        tPag,
        count: entry.count,
        amount: money(entry.amount),
      })),
    change: money(change),
    cashInDrawer: money(cashReceived.minus(change)),
    cancelled: { count: cancelledCount, total: money(cancelledTotal) },
    pending: { count: pendingCount, total: money(pendingTotal) },
    notIssued,
    firstNumber: first,
    lastNumber: last,
  };
}
