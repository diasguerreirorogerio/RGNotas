import {
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryColumn,
} from 'typeorm';

@Entity('cash_session_notes')
@ForeignKey('CashSessionOrmEntity', ['sessionId'], ['id'], {
  name: 'cash_session_notes_session_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'cash_session_notes_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@Index('uq_cash_session_notes_document', ['nfeDocumentId'], { unique: true })
export class CashSessionNoteOrmEntity {
  @PrimaryColumn({
    name: 'session_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_cash_session_notes',
  })
  sessionId!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @PrimaryColumn({
    name: 'nfe_document_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_cash_session_notes',
  })
  nfeDocumentId!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
