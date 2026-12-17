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

@Entity('purchase_notes')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'purchase_notes_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'purchase_notes_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_purchase_notes_environment', `environment IN ('test', 'live')`)
@Check(
  'ck_purchase_notes_status',
  `status IN ('authorized', 'denied', 'cancelled')`,
)
@Index(
  'uq_purchase_notes_company_key',
  ['companyId', 'environment', 'accessKey'],
  { unique: true },
)
@Index('idx_purchase_notes_tenant_issued', [
  'tenantId',
  'environment',
  'companyId',
  'issuedAt',
])
export class PurchaseNoteOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'access_key', type: 'varchar', length: 44 })
  accessKey!: string;
  @Column({ type: 'varchar', length: 15, nullable: true }) nsu!: string | null;
  @Column({ name: 'issuer_tax_id', type: 'varchar', length: 14 })
  issuerTaxId!: string;
  @Column({ name: 'issuer_name', type: 'varchar', length: 200 })
  issuerName!: string;
  @Column({ name: 'issued_at', type: 'timestamptz', nullable: true })
  issuedAt!: Date | null;
  @Column({ name: 'total_amount', type: 'numeric', precision: 15, scale: 2 })
  totalAmount!: string;
  @Column({ type: 'varchar', length: 12 }) status!: string;
  @Column({ name: 'full_xml', type: 'text', nullable: true })
  fullXml!: string | null;
  @Column({ name: 'awareness_sent_at', type: 'timestamptz', nullable: true })
  awarenessSentAt!: Date | null;
  @Column({
    name: 'awareness_protocol',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  awarenessProtocol!: string | null;
  @Column({ name: 'imported_at', type: 'timestamptz', nullable: true })
  importedAt!: Date | null;
  @Column({ name: 'stock_added_at', type: 'timestamptz', nullable: true })
  stockAddedAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
