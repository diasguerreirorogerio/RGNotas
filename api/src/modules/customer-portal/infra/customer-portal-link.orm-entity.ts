import {
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** Mirrors `customer_portal_links`: the page of one customer of one company. */
@Entity('customer_portal_links')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'customer_portal_links_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@Index('uq_customer_portal_links_token', ['tokenHash'], { unique: true })
export class CustomerPortalLinkOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'tax_id', type: 'varchar', length: 14 }) taxId!: string;
  @Column({ name: 'token_hash', type: 'char', length: 64 }) tokenHash!: string;
  @Column({ name: 'token_ciphertext', type: 'text' }) tokenCiphertext!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;
}
