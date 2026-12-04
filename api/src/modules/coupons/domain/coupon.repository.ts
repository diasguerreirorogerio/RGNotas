import type { Coupon } from './coupon';

export type CouponWithUse = Coupon & { redemptions: number };

export type CouponChanges = Partial<
  Pick<
    Coupon,
    | 'description'
    | 'planSlugs'
    | 'cycles'
    | 'maxRedemptions'
    | 'expiresAt'
    | 'active'
  >
>;

export abstract class CouponRepository {
  /** Every coupon, newest first, with how many accounts used it. */
  abstract list(): Promise<CouponWithUse[]>;
  abstract findByCode(code: string): Promise<Coupon | null>;
  abstract findById(id: string): Promise<CouponWithUse | null>;
  /** False when the code already exists. */
  abstract insert(coupon: Coupon): Promise<boolean>;
  abstract update(id: string, changes: CouponChanges): Promise<void>;
  abstract redemptions(couponId: string): Promise<number>;
  abstract usedBy(couponId: string, tenantId: string): Promise<boolean>;
  /** Idempotent: a second confirmation of the same use changes nothing. */
  abstract redeem(input: {
    couponId: string;
    tenantId: string;
    paymentIntentId: string | null;
    discountCents: number;
  }): Promise<void>;
}
