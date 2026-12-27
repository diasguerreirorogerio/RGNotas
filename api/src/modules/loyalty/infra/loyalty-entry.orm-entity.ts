import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** One movement of a customer's cashback: earned on a sale, used on a sale, or adjusted by hand. */
@Entity('loyalty_entries')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'loyalty_entries_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'loyalty_entries_company_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('NfeDocumentOrmEntity', ['nfeDocumentId'], ['id'], {
  name: 'loyalty_entries_nfe_document_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_loyalty_entries_environment', `environment IN ('test', 'live')`)
@Check('ck_loyalty_entries_kind', `kind IN ('earn', 'redeem', 'adjust')`)
@Index('idx_loyalty_entries_customer', [
  'tenantId',
  'environment',
  'companyId',
  'taxId',
])
@Index('uq_loyalty_entries_note_kind', ['nfeDocumentId', 'kind'], {
  unique: true,
  where: 'nfe_document_id IS NOT NULL',
})
export class LoyaltyEntryOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'tax_id', type: 'varchar', length: 14 }) taxId!: string;
  @Column({ type: 'varchar', length: 10 }) kind!: string;
  @Column({ name: 'amount_cents', type: 'bigint' }) amountCents!: string;
  @Column({ name: 'nfe_document_id', type: 'uuid', nullable: true })
  nfeDocumentId!: string | null;
  @Column({ type: 'varchar', length: 200, nullable: true })
  description!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
