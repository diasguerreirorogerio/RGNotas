import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  couponRefusal,
  normalizeCouponCode,
  type Coupon,
} from '../domain/coupon';
import { CouponRepository } from '../domain/coupon.repository';

const REFUSAL_MESSAGES = {
  COUPON_NOT_FOUND: 'Coupon not found or no longer active',
  COUPON_EXPIRED: 'This coupon has expired',
  COUPON_EXHAUSTED: 'This coupon has reached its limit of uses',
  COUPON_ALREADY_USED: 'This account already used this coupon',
  COUPON_NOT_FOR_PLAN: 'This coupon does not apply to this plan or cycle',
} as const;

/** Checks a coupon against a purchase and records its use once the payment is confirmed. */
@Injectable()
export class CouponService {
  constructor(private readonly coupons: CouponRepository) {}

  /** The coupon this account can use on this plan and cycle, or a 4xx naming why not. */
  async resolve(input: {
    code: string;
    tenantId: string;
    planSlug: string;
    cycle: 'monthly' | 'annual';
    now?: Date;
  }): Promise<Coupon> {
    const coupon = await this.coupons.findByCode(
      normalizeCouponCode(input.code),
    );
    const [redemptions, usedByTenant] = coupon
      ? await Promise.all([
          this.coupons.redemptions(coupon.id),
          this.coupons.usedBy(coupon.id, input.tenantId),
        ])
      : [0, false];
    const refusal = couponRefusal(coupon, {
      planSlug: input.planSlug,
      cycle: input.cycle,
      now: input.now ?? new Date(),
      redemptions,
      usedByTenant,
    });
    if (refusal === 'COUPON_NOT_FOUND' || !coupon)
      throw new NotFoundException({
        code: 'COUPON_NOT_FOUND',
        message: REFUSAL_MESSAGES.COUPON_NOT_FOUND,
      });
    if (refusal)
      throw new UnprocessableEntityException({
        code: refusal,
        message: REFUSAL_MESSAGES[refusal],
      });
    return coupon;
  }

  /**
   * Called when a plan payment is confirmed; a repeated confirmation records nothing new. The
   * payment is delivered even if the coupon ran out meanwhile: the customer already paid.
   */
  redeem(input: {
    couponId: string;
    tenantId: string;
    paymentIntentId: string | null;
    discountCents: number;
  }): Promise<void> {
    return this.coupons.redeem(input);
  }
}
