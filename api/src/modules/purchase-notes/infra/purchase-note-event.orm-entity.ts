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

/**
 * Every event the SEFAZ distributed for an NF-e issued to the company: the summary (`resEvento`) or
 * the full `procEventoNFe`. Tied to the note by its access key, because an event can arrive before
 * the note itself.
 */
@Entity('purchase_note_events')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'purchase_note_events_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'purchase_note_events_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_purchase_note_events_environment', `environment IN ('test', 'live')`)
@Index(
  'uq_purchase_note_events_event',
  ['companyId', 'environment', 'accessKey', 'eventType', 'sequence'],
  { unique: true },
)
@Index('idx_purchase_note_events_tenant_occurred', [
  'tenantId',
  'environment',
  'companyId',
  'occurredAt',
])
export class PurchaseNoteEventOrmEntity {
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
  @Column({ name: 'registered_at', type: 'timestamptz', nullable: true })
  registeredAt!: Date | null;
  @Column({
    name: 'author_tax_id',
    type: 'varchar',
    length: 14,
    nullable: true,
  })
  authorTaxId!: string | null;
  @Column({ name: 'author_organ', type: 'varchar', length: 2, nullable: true })
  authorOrgan!: string | null;
  @Column({ type: 'varchar', length: 120 }) description!: string;
  @Column({ type: 'text', nullable: true }) detail!: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true })
  protocol!: string | null;
  @Column({ type: 'boolean', default: false }) full!: boolean;
  @Column({ type: 'text' }) xml!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
