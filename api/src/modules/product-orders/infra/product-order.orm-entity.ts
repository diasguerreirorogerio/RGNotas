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

@Entity('product_orders')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'product_orders_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'product_orders_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_product_orders_environment', `environment IN ('test', 'live')`)
@Check(
  'ck_product_orders_status',
  `status IN ('open', 'accepted', 'declined', 'invoiced')`,
)
@Check('ck_product_orders_total', `total_cents >= 0`)
@Check(
  'ck_product_orders_invoiced',
  `(status = 'invoiced') = (nfe_document_id IS NOT NULL AND invoiced_at IS NOT NULL)`,
)
@Index('uq_product_orders_number', ['tenantId', 'environment', 'number'], {
  unique: true,
})
@Index('idx_product_orders_tenant_status', [
  'tenantId',
  'environment',
  'status',
  'createdAt',
])
@Index('idx_product_orders_company', ['companyId'])
@ForeignKey('SalespersonOrmEntity', ['salespersonId'], ['id'], {
  name: 'product_orders_salesperson_id_fkey',
  onDelete: 'SET NULL',
})
@Index('idx_product_orders_salesperson', ['salespersonId', 'createdAt'])
@Index(
  'uq_product_orders_external_ref',
  ['tenantId', 'environment', 'externalRef'],
  { unique: true, where: `external_ref IS NOT NULL` },
)
export class ProductOrderOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ type: 'integer' }) number!: number;
  @Column({ type: 'jsonb' }) customer!: Record<string, unknown>;
  @Column({ type: 'jsonb' }) items!: Array<Record<string, unknown>>;
  @Column({ name: 'total_cents', type: 'bigint' }) totalCents!: string;
  @Column({ type: 'text', nullable: true }) notes!: string | null;
  @Column({ name: 'delivery_date', type: 'date', nullable: true })
  deliveryDate!: string | null;
  @Column({ type: 'varchar', length: 12, default: 'open' }) status!: string;
  @Column({ name: 'nfe_document_id', type: 'uuid', nullable: true })
  nfeDocumentId!: string | null;
  @Column({ name: 'invoiced_at', type: 'timestamptz', nullable: true })
  invoicedAt!: Date | null;
  @Column({ name: 'salesperson_id', type: 'uuid', nullable: true })
  salespersonId!: string | null;
  @Column({
    name: 'payment_terms',
    type: 'varchar',
    length: 60,
    nullable: true,
  })
  paymentTerms!: string | null;
  @Column({ name: 'external_ref', type: 'varchar', length: 40, nullable: true })
  externalRef!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
