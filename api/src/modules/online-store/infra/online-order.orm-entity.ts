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

@Entity('online_orders')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'online_orders_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'online_orders_company_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('OnlineStoreConnectionOrmEntity', ['connectionId'], ['id'], {
  name: 'online_orders_connection_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_online_orders_environment', `environment IN ('test', 'live')`)
@Check(
  'ck_online_orders_status',
  `status IN ('pending', 'invoiced', 'ignored')`,
)
@Check(
  'ck_online_orders_invoiced',
  `(status = 'invoiced') = (nfe_document_id IS NOT NULL)`,
)
@Index('uq_online_orders_external', ['connectionId', 'externalId'], {
  unique: true,
})
@Index('idx_online_orders_tenant_status', [
  'tenantId',
  'environment',
  'status',
  'createdAt',
])
export class OnlineOrderOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'connection_id', type: 'uuid' }) connectionId!: string;
  @Column({ name: 'external_id', type: 'varchar', length: 40 })
  externalId!: string;
  @Column({
    name: 'external_number',
    type: 'varchar',
    length: 40,
    nullable: true,
  })
  externalNumber!: string | null;
  @Column({ type: 'varchar', length: 12, default: 'pending' }) status!: string;
  @Column({ type: 'jsonb' }) customer!: Record<string, unknown>;
  @Column({ type: 'jsonb' }) items!: Array<Record<string, unknown>>;
  @Column({ name: 'shipping_cents', type: 'bigint', default: 0 })
  shippingCents!: string;
  @Column({ name: 'discount_cents', type: 'bigint', default: 0 })
  discountCents!: string;
  @Column({ name: 'total_cents', type: 'bigint' }) totalCents!: string;
  @Column({ name: 'nfe_document_id', type: 'uuid', nullable: true })
  nfeDocumentId!: string | null;
  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
