import { ConflictException, NotFoundException } from '@nestjs/common';
import type { CouponWithUse } from '@/modules/coupons/domain/coupon.repository';
import { PlatformCouponsService } from './platform-coupons.service';

const actor = {
  authUserId: 'u-1',
  email: 'admin@exemplo.com',
  ipHash: 'h',
} as never;

function setup(inserted = true, found: CouponWithUse | null = null) {
  const repo = {
    list: jest.fn().mockResolvedValue([]),
    insert: jest.fn().mockResolvedValue(inserted),
    findById: jest.fn().mockResolvedValue(found),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const audit = { insert: jest.fn().mockResolvedValue(undefined) };
  return {
    repo,
    audit,
    service: new PlatformCouponsService(repo as never, audit as never),
  };
}

const existing: CouponWithUse = {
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
  createdAt: new Date('2026-12-01T00:00:00Z'),
  redemptions: 4,
};

describe('PlatformCouponsService', () => {
  it('creates a coupon in upper case and audits it', async () => {
    const f = setup();
    const coupon = await f.service.create(actor, {
      code: ' bemvindo ',
      percentOff: 10,
      planSlugs: ['solo', 'solo'],
      expiresAt: '2027-01-31T23:59:59-03:00',
    });
    expect(coupon).toMatchObject({
      code: 'BEMVINDO',
      percentOff: 10,
      planSlugs: ['solo'],
      expiresAt: '2027-02-01T02:59:59.000Z',
      redemptions: 0,
    });
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'coupon_created', success: true }),
    );
  });

  it.each([
    [{ code: 'AB', percentOff: 10 }],
    [{ code: 'ABC' }],
    [{ code: 'ABC', percentOff: 10, amountOffCents: 100 }],
    [{ code: 'ABC', percentOff: 95 }],
    [{ code: 'ABC', percentOff: 10, planSlugs: ['nao-existe'] }],
  ])('refuses %j and audits the failure', async (input) => {
    const f = setup();
    await expect(f.service.create(actor, input)).rejects.toMatchObject({
      response: { code: 'COUPON_INVALID' },
    });
    expect(f.repo.insert).not.toHaveBeenCalled();
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
    );
  });

  it('answers 409 for a code already used', async () => {
    await expect(
      setup(false).service.create(actor, { code: 'ABC', amountOffCents: 500 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('changes only the limits, keeping the uses', async () => {
    const f = setup(true, existing);
    const coupon = await f.service.update(actor, 'c-1', {
      active: false,
      maxRedemptions: 10,
    });
    expect(f.repo.update).toHaveBeenCalledWith('c-1', {
      active: false,
      maxRedemptions: 10,
    });
    expect(coupon).toMatchObject({
      active: false,
      maxRedemptions: 10,
      redemptions: 4,
      percentOff: 10,
    });
    await expect(
      setup().service.update(actor, 'x', { active: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
