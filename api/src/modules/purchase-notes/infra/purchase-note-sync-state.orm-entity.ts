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

@Entity('purchase_note_sync_states')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'purchase_note_sync_states_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'purchase_note_sync_states_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check(
  'ck_purchase_note_sync_states_environment',
  `environment IN ('test', 'live')`,
)
@Index('uq_purchase_note_sync_states_company', ['companyId', 'environment'], {
  unique: true,
})
@Index('idx_purchase_note_sync_states_due', ['autoSync', 'nextAllowedAt'])
export class PurchaseNoteSyncStateOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({
    name: 'last_nsu',
    type: 'varchar',
    length: 15,
    default: '000000000000000',
  })
  lastNsu!: string;
  @Column({
    name: 'max_nsu',
    type: 'varchar',
    length: 15,
    default: '000000000000000',
  })
  maxNsu!: string;
  @Column({ name: 'next_allowed_at', type: 'timestamptz', nullable: true })
  nextAllowedAt!: Date | null;
  @Column({ name: 'auto_sync', type: 'boolean', default: false })
  autoSync!: boolean;
  @Column({ name: 'auto_request_xml', type: 'boolean', default: false })
  autoRequestXml!: boolean;
  @Column({ name: 'events_digest', type: 'boolean', default: false })
  eventsDigest!: boolean;
  @Column({
    name: 'key_window_started_at',
    type: 'timestamptz',
    nullable: true,
  })
  keyWindowStartedAt!: Date | null;
  @Column({ name: 'key_queries', type: 'smallint', default: 0 })
  keyQueries!: number;
  @Column({ name: 'last_synced_at', type: 'timestamptz', nullable: true })
  lastSyncedAt!: Date | null;
  @Column({ name: 'last_result', type: 'varchar', length: 12, nullable: true })
  lastResult!: string | null;
  @Column({
    name: 'last_message',
    type: 'varchar',
    length: 300,
    nullable: true,
  })
  lastMessage!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
