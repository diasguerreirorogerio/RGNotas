import {
  ForeignKey,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'tenants' })
@ForeignKey('PlanOrmEntity', ['planId'], ['id'], {
  name: 'fk_tenants_plan',
  onDelete: 'RESTRICT',
})
export class TenantOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'plan_id', type: 'uuid', nullable: true })
  planId!: string | null;

  /** Suspended by the platform admin: the account is blocked until reactivated. */
  @Column({ name: 'suspended_at', type: 'timestamptz', nullable: true })
  suspendedAt!: Date | null;

  @Column({
    name: 'suspended_reason',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  suspendedReason!: string | null;

  /** Who suspended it: the platform admin, or an unpaid plan (lifts by itself once paid). */
  @Column({
    name: 'suspension_kind',
    type: 'varchar',
    length: 16,
    nullable: true,
  })
  suspensionKind!: 'admin' | 'nonpayment' | null;

  /** "Excluir conta (LGPD)": the account is closed for good (it stays suspended). */
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;

  /** NF-e and NFC-e released in production for this account (also needs NFE_PRODUCTION_ENABLED). */
  @Column({ name: 'nfe_live_enabled_at', type: 'timestamptz', nullable: true })
  nfeLiveEnabledAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
