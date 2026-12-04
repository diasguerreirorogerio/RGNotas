import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'coupons' })
@Index('uq_coupons_code', ['code'], { unique: true })
@Check(
  'ck_coupons_discount',
  `("percent_off" IS NULL) <> ("amount_off_cents" IS NULL)`,
)
@Check(
  'ck_coupons_percent',
  `"percent_off" IS NULL OR ("percent_off" BETWEEN 1 AND 90)`,
)
@Check(
  'ck_coupons_amount',
  `"amount_off_cents" IS NULL OR "amount_off_cents" > 0`,
)
@Check('ck_coupons_cycles', `"cycles" IN ('any', 'monthly', 'annual')`)
@Check('ck_coupons_max', `"max_redemptions" IS NULL OR "max_redemptions" > 0`)
export class CouponOrmEntity {
  @PrimaryColumn('uuid') id!: string;
  @Column({ type: 'varchar', length: 30 }) code!: string;
  @Column({ type: 'varchar', length: 200, nullable: true })
  description!: string | null;
  @Column({ name: 'percent_off', type: 'int', nullable: true })
  percentOff!: number | null;
  @Column({ name: 'amount_off_cents', type: 'int', nullable: true })
  amountOffCents!: number | null;
  @Column({ name: 'plan_slugs', type: 'text', array: true, default: '{}' })
  planSlugs!: string[];
  @Column({ type: 'varchar', length: 10, default: 'any' }) cycles!: string;
  @Column({ name: 'max_redemptions', type: 'int', nullable: true })
  maxRedemptions!: number | null;
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt!: Date | null;
  @Column({ type: 'boolean', default: true }) active!: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
