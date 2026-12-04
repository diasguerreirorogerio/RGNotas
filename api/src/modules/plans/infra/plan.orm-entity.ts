import { Index as ManagedIndex } from 'typeorm';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'plans' })
@Check(
  'ck_plans_support_tier',
  `"support_tier" IN ('community', 'email', 'priority')`,
)
@Check('ck_plans_visibility', `"visibility" IN ('public', 'unlisted')`)
@Check(
  'ck_plans_prices',
  `"monthly_price_cents" >= 0 AND "annual_monthly_cents" >= 0`,
)
@ManagedIndex('idx_plans_cursor', { synchronize: false })
export class PlanOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'slug', type: 'varchar', length: 20, unique: true })
  slug!: string;

  @Column({ name: 'name', type: 'varchar', length: 50 })
  name!: string;

  @Column({ name: 'description', type: 'varchar', length: 500, nullable: true })
  description!: string | null;

  @Column({ name: 'monthly_credit_allowance', type: 'int', default: 0 })
  monthlyCreditAllowance!: number;

  @Column({ name: 'daily_limit', type: 'int', nullable: true })
  dailyLimit!: number | null;

  @Column({ name: 'max_active_companies', type: 'int', default: 1 })
  maxActiveCompanies!: number;

  @Column({ name: 'credit_unit_price_cents', type: 'int', default: 0 })
  creditUnitPriceCents!: number;

  @Column({ name: 'throughput_rps', type: 'int', default: 10 })
  throughputRps!: number;

  @Column({ name: 'includes_webhooks', type: 'boolean', default: true })
  includesWebhooks!: boolean;

  @Column({ name: 'includes_xml_download', type: 'boolean', default: true })
  includesXmlDownload!: boolean;

  @Column({ name: 'includes_pdf_download', type: 'boolean', default: true })
  includesPdfDownload!: boolean;

  @Column({ name: 'includes_api_keys', type: 'boolean', default: true })
  includesApiKeys!: boolean;

  @Column({
    name: 'support_tier',
    type: 'varchar',
    length: 20,
    default: 'community',
  })
  supportTier!: string;

  @Column({ name: 'active', type: 'boolean', default: true })
  active!: boolean;

  /** Catalog (Admin → Planos). Null prices fall back to the built-in catalog. */
  @Column({ name: 'monthly_price_cents', type: 'int', nullable: true })
  monthlyPriceCents!: number | null;

  @Column({ name: 'annual_monthly_cents', type: 'int', nullable: true })
  annualMonthlyCents!: number | null;

  /** On sale: a plan taken off sale keeps its subscribers until they change. */
  @Column({ name: 'sellable', type: 'boolean', default: false })
  sellable!: boolean;

  /** `unlisted`: on sale only through a direct link, not on the price list. */
  @Column({
    name: 'visibility',
    type: 'varchar',
    length: 10,
    default: 'public',
  })
  visibility!: string;

  @Column({ name: 'featured', type: 'boolean', default: false })
  featured!: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder!: number;

  /** Raised on each monthly price change (a new card price is created). */
  @Column({ name: 'price_version', type: 'int', default: 1 })
  priceVersion!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
