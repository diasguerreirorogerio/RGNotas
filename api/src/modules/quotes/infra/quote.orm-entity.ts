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

@Entity('quotes')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'quotes_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'quotes_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_quotes_environment', `environment IN ('test', 'live')`)
@Check(
  'ck_quotes_status',
  `status IN ('open', 'accepted', 'declined', 'invoiced')`,
)
@Check('ck_quotes_amount', `amount_cents > 0`)
@Check('ck_quotes_service_code', `service_code ~ '^[0-9]{6}$'`)
@Check(
  'ck_quotes_invoiced',
  `(status = 'invoiced') = (invoice_id IS NOT NULL AND invoiced_at IS NOT NULL)`,
)
@Index('uq_quotes_number', ['tenantId', 'environment', 'number'], {
  unique: true,
})
@Index('idx_quotes_tenant_status', [
  'tenantId',
  'environment',
  'status',
  'createdAt',
])
@Index('idx_quotes_company', ['companyId'])
export class QuoteOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ type: 'integer' }) number!: number;
  @Column({ type: 'jsonb' }) customer!: Record<string, unknown>;
  @Column({ type: 'text' }) description!: string;
  @Column({ name: 'service_code', type: 'varchar', length: 6 })
  serviceCode!: string;
  @Column({
    name: 'municipality_code',
    type: 'varchar',
    length: 7,
    nullable: true,
  })
  municipalityCode!: string | null;
  @Column({ name: 'amount_cents', type: 'bigint' }) amountCents!: string;
  @Column({ type: 'text', nullable: true }) notes!: string | null;
  @Column({ name: 'valid_until', type: 'date', nullable: true })
  validUntil!: string | null;
  @Column({ type: 'varchar', length: 12, default: 'open' }) status!: string;
  @Column({ name: 'invoice_id', type: 'uuid', nullable: true })
  invoiceId!: string | null;
  @Column({ name: 'invoiced_at', type: 'timestamptz', nullable: true })
  invoicedAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
