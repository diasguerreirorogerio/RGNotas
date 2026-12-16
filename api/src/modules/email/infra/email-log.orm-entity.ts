import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** The e-mail log (Admin → E-mails). Global, not a tenant's: no RLS. Written by EmailLogStore. */
@Entity('email_log')
@Check('ck_email_log_status', `status IN ('queued', 'sent', 'failed')`)
@Index('ix_email_log_created_at', ['createdAt'])
@Index('ix_email_log_recipient', ['recipient', 'createdAt'])
export class EmailLogOrmEntity {
  @PrimaryColumn({ name: 'email_id', type: 'varchar', length: 80 })
  emailId!: string;
  @Column({ type: 'varchar', length: 40 }) kind!: string;
  @Column({ type: 'varchar', length: 320 }) recipient!: string;
  @Column({ type: 'varchar', length: 300, nullable: true })
  subject!: string | null;
  @Column({ type: 'varchar', length: 10, default: 'queued' }) status!: string;
  @Column({ type: 'integer', default: 0 }) attempts!: number;
  @Column({ type: 'varchar', length: 500, nullable: true })
  error!: string | null;
  @Column({ name: 'provider_id', type: 'varchar', length: 200, nullable: true })
  providerId!: string | null;
  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt!: Date;
  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt!: Date;
}
