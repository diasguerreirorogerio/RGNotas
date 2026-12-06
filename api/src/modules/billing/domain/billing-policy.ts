import type { BillingState } from './billing.repository';

const DAY_MS = 86_400_000;
/** Days a paid plan keeps working after the due date when the admin chose none. */
export const DEFAULT_PAYMENT_GRACE_DAYS = 7;
/** Days after the grace before an unpaid account is suspended, when the admin set none. */
export const DEFAULT_NONPAYMENT_SUSPEND_DAYS = 15;
export const PAYMENT_GRACE_MS = DEFAULT_PAYMENT_GRACE_DAYS * DAY_MS;
let graceDays = DEFAULT_PAYMENT_GRACE_DAYS;

/**
 * Set from Admin → Cobrança (PaymentSettingsService keeps it in step in every process). Out of
 * range or missing values fall back to the default.
 */
export function setPaymentGraceDays(days: number | null | undefined): void {
  graceDays =
    typeof days === 'number' &&
    Number.isInteger(days) &&
    days >= 0 &&
    days <= 30
      ? days
      : DEFAULT_PAYMENT_GRACE_DAYS;
}

export function paymentGraceDays(): number {
  return graceDays;
}

export function paymentGraceMs(): number {
  return graceDays * DAY_MS;
}

export function usageSummary(
  included: number,
  authorized: number,
  reserved: number,
) {
  return {
    included_remaining: Math.max(0, included - authorized - reserved),
    hard_limit: included,
  };
}

export function hasPaidAccess(
  status: string | null,
  paidUntil: Date | null,
  now = new Date(),
): boolean {
  if (!paidUntil || !['active', 'past_due'].includes(status ?? ''))
    return false;
  return now.getTime() < paidUntil.getTime() + paymentGraceMs();
}

/** A plan the platform admin granted without a charge, while it lasts (null `until` = no end). */
export function hasComplimentaryAccess(
  since: Date | null,
  until: Date | null,
  now = new Date(),
): boolean {
  if (!since) return false;
  return !until || now.getTime() < until.getTime();
}

/** Paid access from a provider (grace included) or from a complimentary grant. */
export function hasPlanAccess(
  billing: Pick<
    BillingState,
    'stripeStatus' | 'paidUntil' | 'complimentarySince' | 'complimentaryUntil'
  > | null,
  now = new Date(),
): boolean {
  if (!billing) return false;
  return (
    hasComplimentaryAccess(
      billing.complimentarySince,
      billing.complimentaryUntil,
      now,
    ) || hasPaidAccess(billing.stripeStatus, billing.paidUntil, now)
  );
}

export function calendarPeriod(now = new Date()) {
  return {
    start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}

/** Adds whole UTC months, clamping the day to the last day of shorter months. */
export function addUtcMonths(date: Date, months: number): Date {
  const target = new Date(date.getTime());
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target;
}

/**
 * A paid plan whose period ended but whose payment still covers `now` (annual
 * plans) moves to the month that contains `now`, keeping the original anchor day.
 */
export function rollPeriod(
  start: Date,
  end: Date,
  paidUntil: Date | null,
  now: Date,
): { start: Date; end: Date } {
  if (!paidUntil || end.getTime() > now.getTime()) return { start, end };
  if (paidUntil.getTime() <= now.getTime()) return { start, end };
  let months = 0;
  let nextStart = start;
  let nextEnd = end;
  while (nextEnd.getTime() <= now.getTime()) {
    months += 1;
    nextStart = addUtcMonths(start, months);
    nextEnd = addUtcMonths(start, months + 1);
  }
  return { start: nextStart, end: nextEnd };
}
