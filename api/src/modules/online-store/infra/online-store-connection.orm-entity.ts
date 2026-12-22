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

@Entity('online_store_connections')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'online_store_connections_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'online_store_connections_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check(
  'ck_online_store_connections_environment',
  `environment IN ('test', 'live')`,
)
@Check('ck_online_store_connections_platform', `platform IN ('nuvemshop')`)
@Index('uq_online_store_connections_public', ['publicId'], { unique: true })
@Index(
  'uq_online_store_connections_company',
  ['tenantId', 'environment', 'companyId', 'platform'],
  { unique: true },
)
export class OnlineStoreConnectionOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ type: 'varchar', length: 20 }) platform!: string;
  @Column({ name: 'public_id', type: 'varchar', length: 40 }) publicId!: string;
  @Column({ name: 'store_id', type: 'varchar', length: 20 }) storeId!: string;
  @Column({ name: 'access_token_enc', type: 'text' }) accessTokenEnc!: string;
  @Column({ name: 'app_secret_enc', type: 'text' }) appSecretEnc!: string;
  @Column({ name: 'last_event_at', type: 'timestamptz', nullable: true })
  lastEventAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
