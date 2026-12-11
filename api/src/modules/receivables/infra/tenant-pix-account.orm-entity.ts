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

@Entity('tenant_pix_accounts')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'tenant_pix_accounts_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_tenant_pix_accounts_environment', `environment IN ('test', 'live')`)
@Check('ck_tenant_pix_accounts_provider', `provider IN ('woovi', 'efi')`)
@Index('uq_tenant_pix_accounts_tenant_env', ['tenantId', 'environment'], {
  unique: true,
})
export class TenantPixAccountOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ type: 'varchar', length: 20, default: 'woovi' }) provider!: string;
  /** Woovi: the App ID. Efí: JSON with the client id, secret, .p12 (base64) and Pix key. */
  @Column({ name: 'app_id_encrypted', type: 'text' }) appIdEncrypted!: string;
  @Column({ name: 'webhook_token_hash', type: 'varchar', length: 64 })
  webhookTokenHash!: string;
  @Column({ name: 'webhook_ready', type: 'boolean', default: false })
  webhookReady!: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
