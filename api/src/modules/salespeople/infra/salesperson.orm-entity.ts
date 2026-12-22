import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Someone who sells at the counter, with a commission rate. */
@Entity('salespeople')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'salespeople_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'salespeople_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_salespeople_environment', `environment IN ('test', 'live')`)
@Check(
  'ck_salespeople_commission',
  `commission_percent >= 0 AND commission_percent <= 100`,
)
@Check(
  'ck_salespeople_max_discount',
  `max_discount_percent IS NULL OR (max_discount_percent >= 0 AND max_discount_percent <= 100)`,
)
@Check(
  'ck_salespeople_monthly_goal',
  `monthly_goal_cents IS NULL OR monthly_goal_cents >= 0`,
)
@Index(
  'uq_salespeople_member_email',
  ['tenantId', 'environment', 'companyId', 'memberEmail'],
  { unique: true, where: `member_email IS NOT NULL` },
)
@Index('idx_salespeople_company', ['tenantId', 'environment', 'companyId'])
export class SalespersonOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ type: 'varchar', length: 80 }) name!: string;
  @Column({
    name: 'commission_percent',
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: 0,
  })
  commissionPercent!: string;
  @Column({ type: 'boolean', default: true }) active!: boolean;
  /** The member of the account this salesperson signs in as in the sales app; lowercase. */
  @Column({
    name: 'member_email',
    type: 'varchar',
    length: 254,
    nullable: true,
  })
  memberEmail!: string | null;
  /** Largest discount over the price of the day, in percent; null = no limit. */
  @Column({
    name: 'max_discount_percent',
    type: 'numeric',
    precision: 5,
    scale: 2,
    nullable: true,
  })
  maxDiscountPercent!: string | null;
  @Column({ name: 'monthly_goal_cents', type: 'bigint', nullable: true })
  monthlyGoalCents!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
