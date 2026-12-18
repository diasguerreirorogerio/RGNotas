import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('cash_session_movements')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'cash_session_movements_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CashSessionOrmEntity', ['sessionId'], ['id'], {
  name: 'cash_session_movements_session_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_cash_session_movements_kind', `kind IN ('withdrawal', 'supply')`)
@Check('ck_cash_session_movements_amount', `amount > 0`)
@Index('idx_cash_session_movements_session', ['sessionId', 'createdAt'])
export class CashSessionMovementOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ name: 'session_id', type: 'uuid' }) sessionId!: string;
  @Column({ type: 'varchar', length: 10 }) kind!: string;
  @Column({ type: 'numeric', precision: 12, scale: 2 }) amount!: string;
  @Column({ type: 'varchar', length: 200, nullable: true }) note!:
    string | null;
  @Column({ name: 'user_name', type: 'varchar', length: 200 })
  userName!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
