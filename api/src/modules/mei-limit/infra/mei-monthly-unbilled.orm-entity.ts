import {
  Check,
  Column,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** What a MEI sold in a month without a note, by activity: one row per company and month. */
@Entity('mei_monthly_unbilled')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'mei_monthly_unbilled_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_mei_monthly_unbilled_month', 'month BETWEEN 1 AND 12')
@Check(
  'ck_mei_monthly_unbilled_amounts',
  'commerce >= 0 AND industry >= 0 AND services >= 0',
)
@Index('uq_mei_monthly_unbilled_month', ['companyId', 'year', 'month'], {
  unique: true,
})
@Index('idx_mei_monthly_unbilled_tenant', ['tenantId'])
export class MeiMonthlyUnbilledOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ type: 'smallint' }) year!: number;
  @Column({ type: 'smallint' }) month!: number;
  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  commerce!: string;
  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  industry!: string;
  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  services!: string;
  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt!: Date;
}
