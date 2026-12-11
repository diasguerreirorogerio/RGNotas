/** A discount on the first payment of a plan, made in Admin → Cupons. */
export interface Coupon {
  id: string;
  /** Upper case: "BEMVINDO10". */
  code: string;
  description: string | null;
  /** One of the two: a percentage (1 to 90) or a fixed amount. */
  percentOff: number | null;
  amountOffCents: number | null;
  /** Empty: every paid plan. */
  planSlugs: string[];
  cycles: 'any' | 'monthly' | 'annual';
  /** Null: no limit. */
  maxRedemptions: number | null;
  expiresAt: Date | null;
  active: boolean;
  createdAt: Date;
}

/** Letters, digits, hyphen and underscore, 3 to 30 characters (stored in upper case). */
export const COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,29}$/;

export const normalizeCouponCode = (code: string) => code.trim().toUpperCase();

/** A Pix charge never goes below R$ 0,01. */
export const MIN_CHARGE_CENTS = 1;

/** Stripe refuses card charges below R$ 0,50. */
export const CARD_MIN_CHARGE_CENTS = 50;

/** What the coupon takes off a charge, keeping at least `minChargeCents` to pay. */
export function couponDiscount(
  coupon: Pick<Coupon, 'percentOff' | 'amountOffCents'>,
  amountCents: number,
  minChargeCents: number = MIN_CHARGE_CENTS,
): number {
  const raw =
    coupon.percentOff !== null
      ? Math.round((amountCents * coupon.percentOff) / 100)
      : (coupon.amountOffCents ?? 0);
  return Math.max(0, Math.min(raw, amountCents - minChargeCents));
}

export type CouponRefusal =
  | 'COUPON_NOT_FOUND'
  | 'COUPON_EXPIRED'
  | 'COUPON_EXHAUSTED'
  | 'COUPON_ALREADY_USED'
  | 'COUPON_NOT_FOR_PLAN';

/** Why a coupon cannot be used on this purchase, or null when it can. */
export function couponRefusal(
  coupon: Coupon | null,
  input: {
    planSlug: string;
    cycle: 'monthly' | 'annual';
    now: Date;
    redemptions: number;
    usedByTenant: boolean;
  },
): CouponRefusal | null {
  if (!coupon || !coupon.active) return 'COUPON_NOT_FOUND';
  if (coupon.expiresAt && coupon.expiresAt.getTime() <= input.now.getTime())
    return 'COUPON_EXPIRED';
  if (input.usedByTenant) return 'COUPON_ALREADY_USED';
  if (
    coupon.maxRedemptions !== null &&
    input.redemptions >= coupon.maxRedemptions
  )
    return 'COUPON_EXHAUSTED';
  if (
    (coupon.planSlugs.length > 0 &&
      !coupon.planSlugs.includes(input.planSlug)) ||
    (coupon.cycles !== 'any' && coupon.cycles !== input.cycle)
  )
    return 'COUPON_NOT_FOR_PLAN';
  return null;
}
