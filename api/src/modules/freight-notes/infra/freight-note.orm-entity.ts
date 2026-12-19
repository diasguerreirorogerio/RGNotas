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

/** A CT-e the Ambiente Nacional distributed to the company, with its full XML. */
@Entity('freight_notes')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'freight_notes_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'freight_notes_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_freight_notes_environment', `environment IN ('test', 'live')`)
@Check('ck_freight_notes_status', `status IN ('authorized', 'cancelled')`)
@Index('uq_freight_notes_key', ['companyId', 'environment', 'accessKey'], {
  unique: true,
})
@Index('idx_freight_notes_tenant_issued', [
  'tenantId',
  'environment',
  'companyId',
  'issuedAt',
])
export class FreightNoteOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'access_key', type: 'varchar', length: 44 })
  accessKey!: string;
  @Column({ type: 'varchar', length: 15, nullable: true }) nsu!: string | null;
  @Column({ type: 'varchar', length: 9 }) number!: string;
  @Column({ type: 'varchar', length: 3 }) series!: string;
  @Column({ name: 'issuer_tax_id', type: 'varchar', length: 14 })
  issuerTaxId!: string;
  @Column({ name: 'issuer_name', type: 'varchar', length: 200 })
  issuerName!: string;
  @Column({ name: 'issued_at', type: 'timestamptz', nullable: true })
  issuedAt!: Date | null;
  @Column({ type: 'numeric', precision: 15, scale: 2, default: 0 })
  amount!: string;
  @Column({ name: 'taker_role', type: 'varchar', length: 10, nullable: true })
  takerRole!: string | null;
  @Column({ name: 'taker_tax_id', type: 'varchar', length: 14, nullable: true })
  takerTaxId!: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true })
  origin!: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true })
  destination!: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true })
  protocol!: string | null;
  @Column({ type: 'varchar', length: 12, default: 'authorized' })
  status!: string;
  @Column({ type: 'text' }) xml!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/** An event of a CT-e the company received (cancellation, correction letter, delivery...). */
@Entity('freight_note_events')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'freight_note_events_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'freight_note_events_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_freight_note_events_environment', `environment IN ('test', 'live')`)
@Index(
  'uq_freight_note_events_event',
  ['companyId', 'environment', 'accessKey', 'eventType', 'sequence'],
  { unique: true },
)
@Index('idx_freight_note_events_tenant_occurred', [
  'tenantId',
  'environment',
  'companyId',
  'occurredAt',
])
export class FreightNoteEventOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'access_key', type: 'varchar', length: 44 })
  accessKey!: string;
  @Column({ type: 'varchar', length: 15, nullable: true }) nsu!: string | null;
  @Column({ name: 'event_type', type: 'varchar', length: 6 })
  eventType!: string;
  @Column({ type: 'smallint' }) sequence!: number;
  @Column({ name: 'occurred_at', type: 'timestamptz', nullable: true })
  occurredAt!: Date | null;
  @Column({ type: 'varchar', length: 120 }) description!: string;
  @Column({ type: 'varchar', length: 64, nullable: true })
  protocol!: string | null;
  @Column({ type: 'text' }) xml!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/** Where the reading of the CT-e distribution stopped, per company and environment. */
@Entity('freight_note_sync_states')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'freight_note_sync_states_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'freight_note_sync_states_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check(
  'ck_freight_note_sync_states_environment',
  `environment IN ('test', 'live')`,
)
@Index('uq_freight_note_sync_states_company', ['companyId', 'environment'], {
  unique: true,
})
@Index('idx_freight_note_sync_states_due', ['autoSync', 'nextAllowedAt'])
export class FreightNoteSyncStateOrmEntity {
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
