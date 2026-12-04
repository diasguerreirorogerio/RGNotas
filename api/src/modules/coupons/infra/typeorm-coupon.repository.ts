import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Coupon } from '../domain/coupon';
import {
  CouponRepository,
  type CouponChanges,
  type CouponWithUse,
} from '../domain/coupon.repository';
import { CouponOrmEntity } from './coupon.orm-entity';
import { CouponRedemptionOrmEntity } from './coupon-redemption.orm-entity';

const toDomain = (e: CouponOrmEntity): Coupon => ({
  id: e.id,
  code: e.code,
  description: e.description,
  percentOff: e.percentOff,
  amountOffCents: e.amountOffCents,
  planSlugs: e.planSlugs ?? [],
  cycles: e.cycles === 'monthly' || e.cycles === 'annual' ? e.cycles : 'any',
  maxRedemptions: e.maxRedemptions,
  expiresAt: e.expiresAt,
  active: e.active,
  createdAt: e.createdAt,
});

@Injectable()
export class TypeOrmCouponRepository implements CouponRepository {
  constructor(
    @InjectRepository(CouponOrmEntity)
    private readonly coupons: Repository<CouponOrmEntity>,
    @InjectRepository(CouponRedemptionOrmEntity)
    private readonly redemptionsRepo: Repository<CouponRedemptionOrmEntity>,
  ) {}

  private async counts(ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.redemptionsRepo
      .createQueryBuilder('r')
      .select('r.coupon_id', 'couponId')
      .addSelect('COUNT(*)::int', 'n')
      .where('r.coupon_id IN (:...ids)', { ids })
      .groupBy('r.coupon_id')
      .getRawMany<{ couponId: string; n: number }>();
    return new Map(rows.map((r) => [r.couponId, Number(r.n)]));
  }

  async list(): Promise<CouponWithUse[]> {
    const rows = await this.coupons.find({ order: { createdAt: 'DESC' } });
    const counts = await this.counts(rows.map((r) => r.id));
    return rows.map((r) => ({
      ...toDomain(r),
      redemptions: counts.get(r.id) ?? 0,
    }));
  }

  async findByCode(code: string): Promise<Coupon | null> {
    const row = await this.coupons.findOne({ where: { code } });
    return row ? toDomain(row) : null;
  }

  async findById(id: string): Promise<CouponWithUse | null> {
    const row = await this.coupons.findOne({ where: { id } });
    if (!row) return null;
    return { ...toDomain(row), redemptions: await this.redemptions(id) };
  }

  async insert(coupon: Coupon): Promise<boolean> {
    const result = await this.coupons
      .createQueryBuilder()
      .insert()
      .values({
        id: coupon.id,
        code: coupon.code,
        description: coupon.description,
        percentOff: coupon.percentOff,
        amountOffCents: coupon.amountOffCents,
        planSlugs: coupon.planSlugs,
        cycles: coupon.cycles,
        maxRedemptions: coupon.maxRedemptions,
        expiresAt: coupon.expiresAt,
        active: coupon.active,
      })
      .onConflict('("code") DO NOTHING')
      .returning(['id'])
      .execute();
    return (result.raw as unknown[]).length > 0;
  }

  async update(id: string, changes: CouponChanges): Promise<void> {
    if (Object.keys(changes).length === 0) return;
    await this.coupons.update({ id }, changes);
  }

  redemptions(couponId: string): Promise<number> {
    return this.redemptionsRepo.count({ where: { couponId } });
  }

  async usedBy(couponId: string, tenantId: string): Promise<boolean> {
    return this.redemptionsRepo.exists({ where: { couponId, tenantId } });
  }

  async redeem(input: {
    couponId: string;
    tenantId: string;
    paymentIntentId: string | null;
    discountCents: number;
  }): Promise<void> {
    await this.redemptionsRepo
      .createQueryBuilder()
      .insert()
      .values({ id: randomUUID(), ...input })
      .onConflict('("coupon_id", "tenant_id") DO NOTHING')
      .execute();
  }
}
