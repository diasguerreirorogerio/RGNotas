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

/** One installment the company owes a supplier (contas a pagar). */
@Entity('payables')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'payables_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'payables_company_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('PurchaseNoteOrmEntity', ['purchaseNoteId'], ['id'], {
  name: 'payables_purchase_note_id_fkey',
  onDelete: 'SET NULL',
})
@Check('ck_payables_environment', `environment IN ('test', 'live')`)
@Check('ck_payables_status', `status IN ('open', 'paid', 'cancelled')`)
@Check('ck_payables_amount', `amount > 0`)
@Index('uq_payables_installment', ['purchaseNoteId', 'installment'], {
  unique: true,
  where: 'purchase_note_id IS NOT NULL',
})
@Index('idx_payables_company_due', [
  'tenantId',
  'environment',
  'companyId',
  'dueDate',
])
export class PayableOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'purchase_note_id', type: 'uuid', nullable: true })
  purchaseNoteId!: string | null;
  @Column({ type: 'varchar', length: 60, nullable: true })
  installment!: string | null;
  @Column({
    name: 'supplier_tax_id',
    type: 'varchar',
    length: 14,
    nullable: true,
  })
  supplierTaxId!: string | null;
  @Column({ name: 'supplier_name', type: 'varchar', length: 120 })
  supplierName!: string;
  @Column({ type: 'varchar', length: 200, nullable: true })
  description!: string | null;
  @Column({ name: 'due_date', type: 'date' }) dueDate!: string;
  @Column({ type: 'numeric', precision: 15, scale: 2 }) amount!: string;
  @Column({ type: 'varchar', length: 10, default: 'open' }) status!: string;
  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
