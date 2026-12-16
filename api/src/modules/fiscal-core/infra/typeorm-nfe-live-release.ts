import { Injectable } from '@nestjs/common';
import { TenantOrmEntity } from '@/infra/persistence/typeorm/entities/tenant.orm-entity';
import { runAsSystem } from '@/infra/persistence/typeorm/tenant-context.storage';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import { NfeLiveRelease } from '../domain/ports/nfe-live-release.port';

/** Reads and writes `tenants.nfe_live_enabled_at`. No cache: a revoked release stops the next note. */
@Injectable()
export class TypeormNfeLiveRelease implements NfeLiveRelease {
  constructor(private readonly db: TypeOrmRepositoryHelper) {}

  async releasedAt(tenantId: string): Promise<Date | null> {
    const row = await runAsSystem('nfe-live-release', () =>
      this.db.repository(TenantOrmEntity).findOne({
        where: { id: tenantId },
        select: { id: true, nfeLiveEnabledAt: true },
      }),
    );
    return row?.nfeLiveEnabledAt ?? null;
  }

  async set(tenantId: string, enabled: boolean): Promise<boolean> {
    const result = await runAsSystem('nfe-live-release', () =>
      this.db
        .repository(TenantOrmEntity)
        .createQueryBuilder()
        .update()
        .set({
          nfeLiveEnabledAt: enabled
            ? () => 'COALESCE(nfe_live_enabled_at, now())'
            : null,
        })
        .where('id = :tenantId', { tenantId })
        .execute(),
    );
    return (result.affected ?? 0) > 0;
  }
}
