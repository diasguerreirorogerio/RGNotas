import {
  COUPON_CODE_PATTERN,
  couponDiscount,
  couponRefusal,
  normalizeCouponCode,
  type Coupon,
} from './coupon';

const coupon = (over: Partial<Coupon> = {}): Coupon => ({
  id: 'c-1',
  code: 'BEMVINDO',
  description: null,
  percentOff: 10,
  amountOffCents: null,
  planSlugs: [],
  cycles: 'any',
  maxRedemptions: null,
  expiresAt: null,
  active: true,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  ...over,
});

const now = new Date('2026-06-01T12:00:00Z');
const use = {
  planSlug: 'solo',
  cycle: 'annual' as const,
  now,
  redemptions: 0,
  usedByTenant: false,
};

describe('coupon rules', () => {
  it('normalizes and validates the code', () => {
    expect(normalizeCouponCode('  bem-vindo10 ')).toBe('BEM-VINDO10');
    expect(COUPON_CODE_PATTERN.test('BEM-VINDO10')).toBe(true);
    expect(COUPON_CODE_PATTERN.test('AB')).toBe(false);
    expect(COUPON_CODE_PATTERN.test('-ABC')).toBe(false);
    expect(COUPON_CODE_PATTERN.test('A B C')).toBe(false);
  });

  it('discounts a percentage or a fixed amount, keeping at least R$ 0,01 by Pix and R$ 0,50 by card', () => {
    expect(couponDiscount(coupon({ percentOff: 10 }), 120000)).toBe(12000);
    expect(couponDiscount(coupon({ percentOff: 15 }), 3333)).toBe(500);
    expect(
      couponDiscount(
        coupon({ percentOff: null, amountOffCents: 5000 }),
        120000,
      ),
    ).toBe(5000);
    expect(
      couponDiscount(coupon({ percentOff: null, amountOffCents: 5000 }), 3000),
    ).toBe(2999);
    expect(couponDiscount(coupon({ percentOff: 100 }), 100)).toBe(99);
    expect(couponDiscount(coupon({ percentOff: 90 }), 1)).toBe(0);
    expect(couponDiscount(coupon({ percentOff: 100 }), 3000, 50)).toBe(2950);
    expect(couponDiscount(coupon({ percentOff: 90 }), 40, 50)).toBe(0);
  });

  it('accepts a coupon that fits the purchase', () => {
    expect(couponRefusal(coupon(), use)).toBeNull();
    expect(
      couponRefusal(
        coupon({
          planSlugs: ['solo'],
          cycles: 'annual',
          maxRedemptions: 5,
          expiresAt: new Date('2026-07-01T00:00:00Z'),
        }),
        { ...use, redemptions: 4 },
      ),
    ).toBeNull();
  });

  it('names why a coupon cannot be used', () => {
    expect(couponRefusal(null, use)).toBe('COUPON_NOT_FOUND');
    expect(couponRefusal(coupon({ active: false }), use)).toBe(
      'COUPON_NOT_FOUND',
    );
    expect(couponRefusal(coupon({ expiresAt: now }), use)).toBe(
      'COUPON_EXPIRED',
    );
    expect(couponRefusal(coupon(), { ...use, usedByTenant: true })).toBe(
      'COUPON_ALREADY_USED',
    );
    expect(
      couponRefusal(coupon({ maxRedemptions: 3 }), { ...use, redemptions: 3 }),
    ).toBe('COUPON_EXHAUSTED');
    expect(couponRefusal(coupon({ planSlugs: ['equipe'] }), use)).toBe(
      'COUPON_NOT_FOR_PLAN',
    );
    expect(couponRefusal(coupon({ cycles: 'monthly' }), use)).toBe(
      'COUPON_NOT_FOR_PLAN',
    );
  });
});
