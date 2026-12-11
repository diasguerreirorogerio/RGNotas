import { Injectable } from '@nestjs/common';
import { LessThan } from 'typeorm';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import type {
  IPasskeyRepository,
  Passkey,
  PasskeyChallenge,
  PasskeyChallengePurpose,
} from '../domain/passkey.repository';
import {
  AuthPasskeyChallengeOrmEntity,
  AuthPasskeyOrmEntity,
} from './passkey.orm-entity';

/** Per-user tables (no tenant, no RLS): every statement is keyed by the user or the credential. */
@Injectable()
export class TypeOrmPasskeyRepository implements IPasskeyRepository {
  constructor(private readonly db: TypeOrmRepositoryHelper) {}

  private passkeys() {
    return this.db.repository(AuthPasskeyOrmEntity);
  }

  private challenges() {
    return this.db.repository(AuthPasskeyChallengeOrmEntity);
  }

  async listForUser(authUserId: string): Promise<Passkey[]> {
    const rows = await this.passkeys().find({
      where: { authUserId },
      order: { createdAt: 'ASC' },
    });
    return rows.map(toPasskey);
  }

  async findByCredentialId(credentialId: string): Promise<Passkey | null> {
    const row = await this.passkeys().findOneBy({ credentialId });
    return row ? toPasskey(row) : null;
  }

  async create(
    passkey: Omit<Passkey, 'createdAt' | 'lastUsedAt'>,
  ): Promise<Passkey> {
    const row = await this.passkeys().save(
      this.passkeys().create({
        id: passkey.id,
        authUserId: passkey.authUserId,
        credentialId: passkey.credentialId,
        publicKey: Buffer.from(passkey.publicKey),
        counter: String(passkey.counter),
        transports: passkey.transports,
        deviceType: passkey.deviceType,
        backedUp: passkey.backedUp,
        name: passkey.name,
        lastUsedAt: null,
      }),
    );
    return toPasskey(row);
  }

  async markUsed(id: string, counter: number, at: Date): Promise<void> {
    await this.passkeys().update(
      { id },
      { counter: String(counter), lastUsedAt: at },
    );
  }

  async rename(
    id: string,
    authUserId: string,
    name: string,
  ): Promise<Passkey | null> {
    const result = await this.passkeys().update({ id, authUserId }, { name });
    if (!result.affected) return null;
    const row = await this.passkeys().findOneBy({ id, authUserId });
    return row ? toPasskey(row) : null;
  }

  async remove(id: string, authUserId: string): Promise<Passkey | null> {
    const row = await this.passkeys().findOneBy({ id, authUserId });
    if (!row) return null;
    const result = await this.passkeys().delete({ id, authUserId });
    return result.affected ? toPasskey(row) : null;
  }

  async saveChallenge(challenge: PasskeyChallenge): Promise<void> {
    // Old challenges go away as new ones come in.
    await this.challenges().delete({ expiresAt: LessThan(new Date()) });
    await this.challenges().insert({
      id: challenge.id,
      purpose: challenge.purpose,
      challenge: challenge.challenge,
      authUserId: challenge.authUserId,
      expiresAt: challenge.expiresAt,
    });
  }

  async takeChallenge(
    id: string,
    purpose: PasskeyChallengePurpose,
    now: Date,
  ): Promise<PasskeyChallenge | null> {
    const rows = await this.challenges()
      .createQueryBuilder()
      .delete()
      .where('id = :id AND purpose = :purpose', { id, purpose })
      .returning('*')
      .execute();
    const raw = (rows.raw as Array<Record<string, unknown>>)[0];
    if (!raw) return null;
    const expiresAt = new Date(raw.expires_at as string | Date);
    if (expiresAt <= now) return null;
    return {
      id: raw.id as string,
      purpose: raw.purpose as PasskeyChallengePurpose,
      challenge: raw.challenge as string,
      authUserId: (raw.auth_user_id as string | null) ?? null,
      expiresAt,
    };
  }
}

function toPasskey(row: AuthPasskeyOrmEntity): Passkey {
  return {
    id: row.id,
    authUserId: row.authUserId,
    credentialId: row.credentialId,
    publicKey: new Uint8Array(row.publicKey),
    counter: Number(row.counter),
    transports: row.transports ?? [],
    deviceType: row.deviceType as Passkey['deviceType'],
    backedUp: row.backedUp,
    name: row.name,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}
