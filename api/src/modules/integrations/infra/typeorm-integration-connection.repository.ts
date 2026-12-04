import { Injectable } from '@nestjs/common';
import { TenantOrmEntity } from '@/infra/persistence/typeorm/entities/tenant.orm-entity';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  runAsSystem,
  runWithTenant,
} from '@/infra/persistence/typeorm/tenant-context.storage';
import { persistTenantEntity } from '@/infra/persistence/typeorm/tenant-scope';
import type {
  ConnectionState,
  IntegrationConnection,
} from '../domain/integration-connection';
import {
  IIntegrationConnectionRepository,
  type ConnectionChanges,
} from '../domain/integration-connection.repository';
import { IntegrationConnectionOrmEntity } from './integration-connection.orm-entity';

@Injectable()
export class TypeOrmIntegrationConnectionRepository extends IIntegrationConnectionRepository {
  constructor(
    @InjectRepository(IntegrationConnectionOrmEntity)
    private readonly repo: Repository<IntegrationConnectionOrmEntity>,
  ) {
    super();
  }

  insert(connection: IntegrationConnection): Promise<IntegrationConnection> {
    return runWithTenant(connection.tenantId, async () => {
      const row = this.repo.create(connection);
      await this.repo.insert(row);
      return this.toDomain(row);
    });
  }

  update(connection: IntegrationConnection): Promise<IntegrationConnection> {
    return runWithTenant(connection.tenantId, async () =>
      this.toDomain(
        await persistTenantEntity(
          this.repo,
          this.repo.create(connection),
          connection.tenantId,
        ),
      ),
    );
  }

  updateIf(
    id: string,
    tenantId: string,
    expected: ConnectionState[],
    changes: ConnectionChanges,
    expectedCredentialsEnc?: string,
  ): Promise<IntegrationConnection | null> {
    return runWithTenant(tenantId, async () => {
      const result = await this.repo.update(
        {
          id,
          tenantId,
          state: In(expected),
          ...(expectedCredentialsEnc === undefined
            ? {}
            : { credentialsEnc: expectedCredentialsEnc }),
        },
        changes,
      );
      if (!result.affected) return null;
      const row = await this.repo.findOne({ where: { id, tenantId } });
      return row ? this.toDomain(row) : null;
    });
  }

  findById(
    id: string,
    tenantId: string,
  ): Promise<IntegrationConnection | null> {
    return runWithTenant(tenantId, async () => {
      const row = await this.repo.findOne({ where: { id, tenantId } });
      return row ? this.toDomain(row) : null;
    });
  }

  listByTenant(tenantId: string): Promise<IntegrationConnection[]> {
    return runWithTenant(tenantId, async () =>
      (
        await this.repo.find({
          where: { tenantId },
          order: { createdAt: 'DESC' },
        })
      ).map((row) => this.toDomain(row)),
    );
  }

  findByPublicId(publicId: string): Promise<IntegrationConnection | null> {
    return runAsSystem('integration-inbound', async () => {
      const row = await this.repo.findOne({ where: { publicId } });
      if (!row) return null;
      // A suspended account (Admin → Usuários) takes no inbound events: the webhook looks unknown.
      const suspended = await this.repo.manager.query<unknown[]>(
        `SELECT 1 FROM ${this.repo.manager.connection.getMetadata(TenantOrmEntity).tablePath} WHERE id = $1 AND suspended_at IS NOT NULL`,
        [row.tenantId],
      );
      return suspended.length > 0 ? null : this.toDomain(row);
    });
  }

  private toDomain(row: IntegrationConnectionOrmEntity): IntegrationConnection {
    return { ...row, state: row.state as IntegrationConnection['state'] };
  }
}
