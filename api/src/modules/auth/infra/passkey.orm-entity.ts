import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { AuthUserOrmEntity } from '@/infra/persistence/typeorm/entities/auth.orm-entities';

@Entity({ name: 'auth_passkeys' })
@Check('chk_auth_passkeys_counter', 'counter >= 0')
@Check(
  'chk_auth_passkeys_device_type',
  "device_type IN ('singleDevice', 'multiDevice')",
)
@Check('chk_auth_passkeys_name', 'char_length(name) BETWEEN 1 AND 60')
@Index('uq_auth_passkeys_credential', ['credentialId'], { unique: true })
@Index('idx_auth_passkeys_user', ['authUserId'])
export class AuthPasskeyOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'auth_user_id', type: 'uuid' })
  authUserId!: string;

  @ManyToOne(() => AuthUserOrmEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'auth_user_id',
    foreignKeyConstraintName: 'auth_passkeys_auth_user_id_fkey',
  })
  user?: AuthUserOrmEntity;

  @Column({ name: 'credential_id', type: 'text' })
  credentialId!: string;

  @Column({ name: 'public_key', type: 'bytea' })
  publicKey!: Buffer;

  @Column({ type: 'bigint', default: 0 })
  counter!: string;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  transports!: string[];

  @Column({ name: 'device_type', type: 'text' })
  deviceType!: string;

  @Column({ name: 'backed_up', type: 'boolean', default: false })
  backedUp!: boolean;

  @Column({ type: 'text' })
  name!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true })
  lastUsedAt!: Date | null;
}

@Entity({ name: 'auth_passkey_challenges' })
@Check(
  'chk_auth_passkey_challenges_purpose',
  "purpose IN ('register', 'login')",
)
@Check(
  'chk_auth_passkey_challenges_user',
  "(purpose = 'register') = (auth_user_id IS NOT NULL)",
)
@Index('idx_auth_passkey_challenges_expires', ['expiresAt'])
export class AuthPasskeyChallengeOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'text' })
  purpose!: string;

  @Column({ type: 'text' })
  challenge!: string;

  @Column({ name: 'auth_user_id', type: 'uuid', nullable: true })
  authUserId!: string | null;

  @ManyToOne(() => AuthUserOrmEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'auth_user_id',
    foreignKeyConstraintName: 'auth_passkey_challenges_auth_user_id_fkey',
  })
  user?: AuthUserOrmEntity;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
