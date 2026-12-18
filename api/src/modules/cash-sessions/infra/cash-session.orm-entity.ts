import {
  Check,
  Column,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('cash_sessions')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'cash_sessions_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'cash_sessions_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_cash_sessions_environment', `environment IN ('test', 'live')`)
@Check('ck_cash_sessions_float', `opening_float >= 0`)
@Check(
  'ck_cash_sessions_closed',
  `(closed_at IS NULL) = (counted_cash IS NULL AND expected_cash IS NULL AND closed_by_name IS NULL)`,
)
@Index(
  'uq_cash_sessions_open',
  ['tenantId', 'environment', 'companyId', 'operatorId'],
  { unique: true, where: 'closed_at IS NULL' },
)
@Index('idx_cash_sessions_company', ['companyId', 'openedAt'])
export class CashSessionOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'operator_id', type: 'uuid' }) operatorId!: string;
  @Column({ name: 'operator_name', type: 'varchar', length: 200 })
  operatorName!: string;
  @Column({ name: 'opened_at', type: 'timestamptz', default: () => 'now()' })
  openedAt!: Date;
  @Column({ name: 'opening_float', type: 'numeric', precision: 12, scale: 2 })
  openingFloat!: string;
  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt!: Date | null;
  @Column({
    name: 'closed_by_name',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  closedByName!: string | null;
  @Column({
    name: 'counted_cash',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  countedCash!: string | null;
  @Column({
    name: 'expected_cash',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  expectedCash!: string | null;
  @Column({ type: 'text', nullable: true }) note!: string | null;
}
