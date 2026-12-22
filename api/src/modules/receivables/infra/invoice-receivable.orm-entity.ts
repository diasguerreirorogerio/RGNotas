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

@Entity('invoice_receivables')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'invoice_receivables_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'invoice_receivables_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_invoice_receivables_environment', `environment IN ('test', 'live')`)
@Check(
  'ck_invoice_receivables_document_type',
  `document_type IN ('nfse', 'nfe', 'nfce')`,
)
@Check('ck_invoice_receivables_amount', `amount_cents > 0`)
@Check(
  'ck_invoice_receivables_status',
  `status IN ('open', 'paid', 'cancelled')`,
)
@Check(
  'ck_invoice_receivables_paid',
  `(status = 'paid') = (paid_at IS NOT NULL)`,
)
@Check(
  'ck_invoice_receivables_paid_via',
  `paid_via IS NULL OR paid_via IN ('pix', 'boleto', 'manual')`,
)
@Check(
  'ck_invoice_receivables_reminder_stage',
  `reminder_stage BETWEEN 0 AND 3`,
)
@Index(
  'uq_invoice_receivables_open_document',
  ['tenantId', 'documentType', 'documentId'],
  { unique: true, where: `status = 'open'` },
)
@Index('uq_invoice_receivables_pix_correlation', ['pixCorrelationId'], {
  unique: true,
  where: `pix_correlation_id IS NOT NULL`,
})
@Index('uq_invoice_receivables_billet_custom', ['billetCustomId'], {
  unique: true,
  where: `billet_custom_id IS NOT NULL`,
})
@Index('idx_invoice_receivables_tenant_due', [
  'tenantId',
  'environment',
  'status',
  'dueDate',
])
@Index('idx_invoice_receivables_document', ['documentId'])
export class InvoiceReceivableOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'document_type', type: 'varchar', length: 10 })
  documentType!: string;
  @Column({ name: 'document_id', type: 'uuid' }) documentId!: string;
  @Column({
    name: 'document_number',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  documentNumber!: string | null;
  @Column({ name: 'amount_cents', type: 'bigint' }) amountCents!: string;
  @Column({ name: 'due_date', type: 'date' }) dueDate!: string;
  @Column({ type: 'varchar', length: 12, default: 'open' }) status!: string;
  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;
  @Column({ name: 'paid_via', type: 'varchar', length: 10, nullable: true })
  paidVia!: string | null;
  @Column({
    name: 'customer_name',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  customerName!: string | null;
  @Column({
    name: 'customer_email',
    type: 'varchar',
    length: 254,
    nullable: true,
  })
  customerEmail!: string | null;
  @Column({
    name: 'pix_correlation_id',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  pixCorrelationId!: string | null;
  @Column({ name: 'pix_br_code', type: 'text', nullable: true })
  pixBrCode!: string | null;
  @Column({ name: 'pix_qr_code_image', type: 'text', nullable: true })
  pixQrCodeImage!: string | null;
  @Column({ name: 'pix_payment_link', type: 'text', nullable: true })
  pixPaymentLink!: string | null;
  @Column({ name: 'pix_expires_at', type: 'timestamptz', nullable: true })
  pixExpiresAt!: Date | null;
  @Column({ name: 'billet_charge_id', type: 'bigint', nullable: true })
  billetChargeId!: string | null;
  @Column({
    name: 'billet_custom_id',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  billetCustomId!: string | null;
  @Column({
    name: 'billet_barcode',
    type: 'varchar',
    length: 60,
    nullable: true,
  })
  billetBarcode!: string | null;
  @Column({ name: 'billet_link', type: 'text', nullable: true })
  billetLink!: string | null;
  @Column({ name: 'billet_pdf_url', type: 'text', nullable: true })
  billetPdfUrl!: string | null;
  @Column({
    name: 'billet_notify_hash',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  billetNotifyHash!: string | null;
  @Column({ type: 'boolean', default: false }) remind!: boolean;
  /** Fiado: CPF/CNPJ of the customer who owes it. */
  @Column({
    name: 'customer_tax_id',
    type: 'varchar',
    length: 14,
    nullable: true,
  })
  customerTaxId!: string | null;
  /** A sale paid with crédito loja (fiado), created when the note is authorized. */
  @Column({ name: 'store_credit', type: 'boolean', default: false })
  storeCredit!: boolean;
  @Column({ name: 'reminder_stage', type: 'smallint', default: 0 })
  reminderStage!: number;
  @Column({ name: 'last_reminder_at', type: 'timestamptz', nullable: true })
  lastReminderAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
