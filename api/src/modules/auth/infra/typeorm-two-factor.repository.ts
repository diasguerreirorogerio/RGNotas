import { Injectable } from '@nestjs/common';
import { IsNull, MoreThan } from 'typeorm';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import {
  ITwoFactorRepository,
  type TwoFactorChallenge,
  type TwoFactorRecord,
} from '../domain/two-factor.repository';
import {
  AuthTwoFactorChallengeOrmEntity,
  AuthUserTwoFactorOrmEntity,
} from './two-factor.orm-entity';

/** Per-user tables (no tenant, no RLS): every statement is keyed by the user or the token hash. */
@Injectable()
export class TypeOrmTwoFactorRepository implements ITwoFactorRepository {
  constructor(private readonly db: TypeOrmRepositoryHelper) {}

  private users() {
    return this.db.repository(AuthUserTwoFactorOrmEntity);
  }

  private challenges() {
    return this.db.repository(AuthTwoFactorChallengeOrmEntity);
  }

  async find(authUserId: string): Promise<TwoFactorRecord | null> {
    const row = await this.users().findOneBy({ authUserId });
    if (!row) return null;
    return {
      authUserId: row.authUserId,
      secretEncrypted: row.secretEncrypted,
      pendingSecretEncrypted: row.pendingSecretEncrypted,
      enabledAt: row.enabledAt,
      lastUsedStep: row.lastUsedStep === null ? null : Number(row.lastUsedStep),
      recoveryCodeHashes: row.recoveryCodeHashes ?? [],
    };
  }

  async savePending(
    authUserId: string,
    pendingSecretEncrypted: string,
  ): Promise<void> {
    await this.users()
      .createQueryBuilder()
      .insert()
      .values({ authUserId, pendingSecretEncrypted, recoveryCodeHashes: [] })
      .orUpdate(['pending_secret_encrypted', 'updated_at'], ['auth_user_id'])
      .execute();
  }

  async enable(
    authUserId: string,
    secretEncrypted: string,
    lastUsedStep: number,
    recoveryCodeHashes: string[],
    at: Date,
  ): Promise<void> {
    await this.users()
      .createQueryBuilder()
      .insert()
      .values({
        authUserId,
        secretEncrypted,
        pendingSecretEncrypted: null,
        enabledAt: at,
        lastUsedStep: String(lastUsedStep),
        recoveryCodeHashes,
        updatedAt: at,
      })
      .orUpdate(
        [
          'secret_encrypted',
          'pending_secret_encrypted',
          'enabled_at',
          'last_used_step',
          'recovery_code_hashes',
          'updated_at',
        ],
        ['auth_user_id'],
      )
      .execute();
  }

  async useStep(
    authUserId: string,
    previous: number | null,
    step: number,
  ): Promise<boolean> {
    const query = this.users()
      .createQueryBuilder()
      .update()
      .set({ lastUsedStep: String(step), updatedAt: new Date() })
      .where('auth_user_id = :authUserId', { authUserId });
    if (previous === null) query.andWhere('last_used_step IS NULL');
    else query.andWhere('last_used_step = :previous', { previous });
    const result = await query.execute();
    return result.affected === 1;
  }

  async useRecoveryCode(authUserId: string, hash: string): Promise<boolean> {
    const result = await this.users()
      .createQueryBuilder()
      .update()
      .set({
        recoveryCodeHashes: () => `recovery_code_hashes - :hash`,
        updatedAt: new Date(),
      })
      .where('auth_user_id = :authUserId', { authUserId })
      .andWhere('recovery_code_hashes ? :hash')
      .setParameters({ hash })
      .execute();
    return result.affected === 1;
  }

  async replaceRecoveryCodes(
    authUserId: string,
    hashes: string[],
  ): Promise<void> {
    await this.users().update(
      { authUserId },
      { recoveryCodeHashes: hashes, updatedAt: new Date() },
    );
  }

  async remove(authUserId: string): Promise<boolean> {
    const result = await this.users().delete({ authUserId });
    return (result.affected ?? 0) > 0;
  }

  async createChallenge(
    challenge: TwoFactorChallenge,
    tokenHash: string,
  ): Promise<void> {
    await this.challenges().insert({
      id: challenge.id,
      tokenHash,
      authUserId: challenge.authUserId,
      isNewUser: challenge.isNewUser,
      userAgent: challenge.userAgent,
      next: challenge.next,
      setupSecretEncrypted: challenge.setupSecretEncrypted,
      attempts: challenge.attempts,
      expiresAt: challenge.expiresAt,
      consumedAt: null,
    });
  }

  async findChallenge(
    tokenHash: string,
    now: Date,
  ): Promise<TwoFactorChallenge | null> {
    const row = await this.challenges().findOneBy({
      tokenHash,
      consumedAt: IsNull(),
      expiresAt: MoreThan(now),
    });
    if (!row) return null;
    return {
      id: row.id,
      authUserId: row.authUserId,
      isNewUser: row.isNewUser,
      userAgent: row.userAgent,
      next: row.next,
      setupSecretEncrypted: row.setupSecretEncrypted,
      attempts: row.attempts,
      expiresAt: row.expiresAt,
    };
  }

  async setChallengeSetupSecret(
    id: string,
    setupSecretEncrypted: string,
  ): Promise<void> {
    await this.challenges().update(
      { id, consumedAt: IsNull() },
      { setupSecretEncrypted },
    );
  }

  async countAttempt(id: string, max: number, now: Date): Promise<boolean> {
    const result = await this.challenges()
      .createQueryBuilder()
      .update()
      .set({ attempts: () => 'attempts + 1' })
      .where('id = :id', { id })
      .andWhere('consumed_at IS NULL')
      .andWhere('expires_at > :now', { now })
      .andWhere('attempts < :max', { max })
      .execute();
    return result.affected === 1;
  }

  async consumeChallenge(id: string, now: Date): Promise<boolean> {
    const result = await this.challenges().update(
      { id, consumedAt: IsNull() },
      { consumedAt: now },
    );
    return result.affected === 1;
  }
}
