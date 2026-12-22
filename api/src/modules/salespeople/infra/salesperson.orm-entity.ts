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
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
