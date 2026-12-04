import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { CouponOrmEntity } from './coupon.orm-entity';

/** One account used one coupon; written when the payment is confirmed (often by a webhook). */
@Entity({ name: 'coupon_redemptions' })
@Index('uq_coupon_redemptions_tenant', ['couponId', 'tenantId'], {
  unique: true,
})
export class CouponRedemptionOrmEntity {
  @PrimaryColumn('uuid') id!: string;
  @Column({ name: 'coupon_id', type: 'uuid' }) couponId!: string;
  @ManyToOne(() => CouponOrmEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'coupon_id',
    foreignKeyConstraintName: 'fk_coupon_redemptions_coupon',
  })
  coupon?: CouponOrmEntity;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ name: 'payment_intent_id', type: 'uuid', nullable: true })
  paymentIntentId!: string | null;
  @Column({ name: 'discount_cents', type: 'int' }) discountCents!: number;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
