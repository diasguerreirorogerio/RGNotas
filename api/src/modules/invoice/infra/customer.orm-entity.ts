import {
  Check,
  Column,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

import type { CustomerAddress } from '../domain/customer-directory';

@Entity('customers')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'customers_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_customers_environment', `environment IN ('test','live')`)
@Index('uq_customers_tax_id', ['tenantId', 'environment', 'taxId'], {
  unique: true,
})
@Check(
  'ck_customers_credit_limit',
  `credit_limit_cents IS NULL OR credit_limit_cents >= 0`,
)
@Check(
  'ck_customers_credit_days',
  `credit_days IS NULL OR credit_days BETWEEN 1 AND 365`,
)
@Index('idx_customers_recent', ['tenantId', 'environment', 'lastUsedAt'])
export class CustomerOrmEntity {
  @PrimaryGeneratedColumn('uuid') declare id: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) declare tenantId: string;
  @Column({ type: 'varchar', length: 10 }) declare environment: string;
  @Column({ name: 'tax_id', type: 'varchar', length: 14 })
  declare taxId: string;
  @Column({ type: 'varchar', length: 300 }) declare name: string;
  @Column({ type: 'varchar', length: 255, nullable: true })
  declare email: string | null;
  @Column({ type: 'jsonb', nullable: true })
  declare address: CustomerAddress | null;
  @Column({ name: 'ind_ie_dest', type: 'smallint', nullable: true })
  declare indIeDest: number | null;
  @Column({
    name: 'state_registration',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  declare stateRegistration: string | null;
  /** Fiado: most the customer may owe in store credit; null = no fiado. */
  @Column({ name: 'credit_limit_cents', type: 'bigint', nullable: true })
  declare creditLimitCents: string | null;
  /** Fiado: days to pay a sale; null = 30. */
  @Column({ name: 'credit_days', type: 'smallint', nullable: true })
  declare creditDays: number | null;
  /** Digits only; saved by the sales team (RG Vendas). */
  @Column({ type: 'varchar', length: 20, nullable: true })
  declare phone: string | null;
  @Column({ name: 'last_used_at', type: 'timestamptz', default: () => 'now()' })
  declare lastUsedAt: Date;
  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  declare createdAt: Date;
  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  declare updatedAt: Date;
}
