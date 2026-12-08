import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'auth_user_two_factor' })
export class AuthUserTwoFactorOrmEntity {
  @PrimaryColumn({ name: 'auth_user_id', type: 'uuid' })
  authUserId!: string;

  @Column({ name: 'secret_encrypted', type: 'text', nullable: true })
  secretEncrypted!: string | null;

  @Column({ name: 'pending_secret_encrypted', type: 'text', nullable: true })
  pendingSecretEncrypted!: string | null;

  @Column({ name: 'enabled_at', type: 'timestamptz', nullable: true })
  enabledAt!: Date | null;

  @Column({ name: 'last_used_step', type: 'bigint', nullable: true })
  lastUsedStep!: string | null;

  @Column({
    name: 'recovery_code_hashes',
    type: 'jsonb',
    default: () => "'[]'",
  })
  recoveryCodeHashes!: string[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt!: Date;
}

@Entity({ name: 'auth_two_factor_challenges' })
export class AuthTwoFactorChallengeOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'token_hash', type: 'text' })
  tokenHash!: string;

  @Column({ name: 'auth_user_id', type: 'uuid' })
  authUserId!: string;

  @Column({ name: 'is_new_user', type: 'boolean', default: false })
  isNewUser!: boolean;

  @Column({ name: 'user_agent', type: 'text' })
  userAgent!: string;

  @Column({ type: 'text', nullable: true })
  next!: string | null;

  @Column({ name: 'setup_secret_encrypted', type: 'text', nullable: true })
  setupSecretEncrypted!: string | null;

  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'consumed_at', type: 'timestamptz', nullable: true })
  consumedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
