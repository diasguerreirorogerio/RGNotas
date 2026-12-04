import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CouponService } from './application/coupon.service';
import { CouponRepository } from './domain/coupon.repository';
import { CouponOrmEntity } from './infra/coupon.orm-entity';
import { CouponRedemptionOrmEntity } from './infra/coupon-redemption.orm-entity';
import { TypeOrmCouponRepository } from './infra/typeorm-coupon.repository';

/** Discount coupons on the first payment of a plan (Admin → Cupons). */
@Module({
  imports: [
    TypeOrmModule.forFeature([CouponOrmEntity, CouponRedemptionOrmEntity]),
  ],
  providers: [
    { provide: CouponRepository, useClass: TypeOrmCouponRepository },
    CouponService,
  ],
  exports: [CouponRepository, CouponService],
})
export class CouponsModule {}
