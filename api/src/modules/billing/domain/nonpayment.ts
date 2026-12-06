const DAY_MS = 86_400_000;
/** How many days before the suspension the last warning goes. */
export const NONPAYMENT_WARNING_DAYS = 3;
/**
 * The suspension only happens within this many days after its date: a pass that missed it
 * catches up, but an account unpaid for months (before this rule existed) is not suddenly blocked.
 */
export const NONPAYMENT_SUSPEND_WINDOW_DAYS = 7;

/** Shown to the team in Admin → Usuários; the account sees its own message. */
export const NONPAYMENT_SUSPENSION_REASON =
  'Suspensa automaticamente por falta de pagamento do plano';

export type NonpaymentStage =
  /** The grace ended: the plan is paused, the account will be suspended on `suspendDay`. */
  | { kind: 'paused'; suspendDay: string }
  /** A few days before the suspension. */
  | { kind: 'warning'; suspendDay: string }
  /** Today the account is suspended. */
  | { kind: 'suspend'; suspendDay: string };

function dayNumber(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/**
 * What an unpaid plan is due today, if anything (days in São Paulo time). The grace ends on
 * `dueDay + graceDays` (the renewal invoice already said the day before was the last one); the
 * account is suspended `suspendDays` later. Each step catches up on the next day when a pass is
 * missed; the ledger keeps each e-mail to one.
 */
export function nonpaymentStage(input: {
  dueDay: string;
  today: string;
  graceDays: number;
  suspendDays: number;
}): NonpaymentStage | null {
  if (input.suspendDays <= 0) return null;
  const pausedDay = addDays(input.dueDay, input.graceDays);
  const suspendDay = addDays(pausedDay, input.suspendDays);
  const today = dayNumber(input.today);
  const suspendAt = dayNumber(suspendDay);
  if (today < dayNumber(pausedDay)) return null;
  if (today >= suspendAt)
    return today - suspendAt < NONPAYMENT_SUSPEND_WINDOW_DAYS
      ? { kind: 'suspend', suspendDay }
      : null;
  const warnAt = suspendAt - NONPAYMENT_WARNING_DAYS;
  if (today >= warnAt && warnAt > dayNumber(pausedDay))
    return { kind: 'warning', suspendDay };
  return { kind: 'paused', suspendDay };
}
