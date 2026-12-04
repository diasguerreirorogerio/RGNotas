import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Coupon } from '../domain/coupon';
import { CouponService } from './coupon.service';

const base: Coupon = {
  id: 'c-1',
  code: 'BEMVINDO',
  description: null,
  percentOff: 10,
  amountOffCents: null,
  planSlugs: [],
  cycles: 'any',
  maxRedemptions: 2,
  expiresAt: null,
  active: true,
  createdAt: new Date(),
};

function setup(found: Coupon | null, redemptions = 0, used = false) {
  const repo = {
    findByCode: jest.fn().mockResolvedValue(found),
    redemptions: jest.fn().mockResolvedValue(redemptions),
    usedBy: jest.fn().mockResolvedValue(used),
    redeem: jest.fn().mockResolvedValue(undefined),
  };
  return { repo, service: new CouponService(repo as never) };
}

const input = {
  code: ' bemvindo ',
  tenantId: 't-1',
  planSlug: 'solo',
  cycle: 'annual' as const,
};

describe('CouponService', () => {
  it('finds the coupon by its upper-case code', async () => {
    const f = setup(base);
    await expect(f.service.resolve(input)).resolves.toBe(base);
    expect(f.repo.findByCode).toHaveBeenCalledWith('BEMVINDO');
    expect(f.repo.usedBy).toHaveBeenCalledWith('c-1', 't-1');
  });

  it('answers 404 for an unknown code and 422 with the reason otherwise', async () => {
    await expect(setup(null).service.resolve(input)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(setup(base, 2).service.resolve(input)).rejects.toMatchObject({
      response: { code: 'COUPON_EXHAUSTED' },
    });
    await expect(
      setup(base, 0, true).service.resolve(input),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('records a use', async () => {
    const f = setup(base);
    const use = {
      couponId: 'c-1',
      tenantId: 't-1',
      paymentIntentId: 'p-1',
      discountCents: 100,
    };
    await f.service.redeem(use);
    expect(f.repo.redeem).toHaveBeenCalledWith(use);
  });
});
