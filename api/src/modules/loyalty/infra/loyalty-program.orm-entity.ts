import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** The cashback rule of one company. */
@Entity('loyalty_programs')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'loyalty_programs_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'loyalty_programs_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_loyalty_programs_environment', `environment IN ('test', 'live')`)
@Check(
  'ck_loyalty_programs_percent',
  `cashback_percent >= 0 AND cashback_percent <= 50`,
)
export class LoyaltyProgramOrmEntity {
  @PrimaryColumn({
    name: 'company_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_loyalty_programs',
  })
  companyId!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ type: 'boolean', default: false }) active!: boolean;
  @Column({
    name: 'cashback_percent',
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: 0,
  })
  cashbackPercent!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
