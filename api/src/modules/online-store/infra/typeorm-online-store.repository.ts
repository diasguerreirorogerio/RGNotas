import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityTarget, type ObjectLiteral } from 'typeorm';
import {
  runAsSystem,
  runWithTenant,
} from '@/infra/persistence/typeorm/tenant-context.storage';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import { ServiceFavoriteOrmEntity } from '@/modules/service-favorites/infra/service-favorite.orm-entity';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  OnlineStoreRepository,
  type CatalogProduct,
  type MappedOrder,
  type OnlineOrder,
  type OnlineOrderCustomer,
  type OnlineOrderItem,
  type OnlineOrderStatus,
  type OnlineStoreConnection,
  type OnlineStoreScope,
} from '../domain/online-order';
import { OnlineOrderOrmEntity } from './online-order.orm-entity';
import { OnlineStoreConnectionOrmEntity } from './online-store-connection.orm-entity';

interface ConnectionRow {
  id: string;
  tenant_id: string;
  environment: string;
  company_id: string;
  platform: string;
  public_id: string;
  store_id: string;
  access_token_enc: string;
  app_secret_enc: string;
  last_event_at: Date | null;
  created_at: Date;
}

interface OrderRow {
  id: string;
  company_id: string;
  connection_id: string;
  external_id: string;
  external_number: string | null;
  status: string;
  customer: OnlineOrderCustomer;
  items: OnlineOrderItem[];
  shipping_cents: string;
  discount_cents: string;
  total_cents: string;
  nfe_document_id: string | null;
  paid_at: Date | null;
  created_at: Date;
}

/** UPDATE ... RETURNING resolves to [rows, affected] in the pg driver. */
function rowsOf<T>(result: T[] | [T[], number]): T[] {
  return (Array.isArray(result[0]) ? result[0] : result) as T[];
}

function toConnection(row: ConnectionRow): OnlineStoreConnection {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    environment: row.environment as ExecutionEnvironment,
    companyId: row.company_id,
    platform: 'nuvemshop',
    publicId: row.public_id,
    storeId: row.store_id,
    lastEventAt: row.last_event_at,
    createdAt: row.created_at,
  };
}

function toOrder(row: OrderRow): OnlineOrder {
  return {
    id: row.id,
    companyId: row.company_id,
    connectionId: row.connection_id,
    externalId: row.external_id,
    externalNumber: row.external_number,
    status: row.status as OnlineOrderStatus,
    customer: row.customer,
    items: row.items,
    shippingCents: Number(row.shipping_cents),
    discountCents: Number(row.discount_cents),
    totalCents: Number(row.total_cents),
    nfeDocumentId: row.nfe_document_id,
    paidAt: row.paid_at,
    createdAt: row.created_at,
  };
}

@Injectable()
export class TypeormOnlineStoreRepository extends OnlineStoreRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(entity: EntityTarget<ObjectLiteral>): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  connections(scope: OnlineStoreScope): Promise<OnlineStoreConnection[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<ConnectionRow[]>(
        `SELECT * FROM ${this.table(OnlineStoreConnectionOrmEntity)} WHERE tenant_id = $1 AND environment = $2 ORDER BY created_at`,
        [scope.tenantId, scope.environment],
      );
      return rows.map(toConnection);
    });
  }

  companyBelongs(scope: OnlineStoreScope, companyId: string): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ id: string }>>(
        `SELECT id FROM ${this.table(CompanyOrmEntity)} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [companyId, scope.tenantId, scope.environment],
      );
      return rows.length > 0;
    });
  }

  /** One store per company: connecting again replaces the store, the token and the secret. */
  saveConnection(
    scope: OnlineStoreScope,
    input: {
      companyId: string;
      publicId: string;
      storeId: string;
      accessTokenEnc: string;
      appSecretEnc: string;
    },
  ): Promise<OnlineStoreConnection> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<ConnectionRow[]>(
        `INSERT INTO ${this.table(OnlineStoreConnectionOrmEntity)} (tenant_id, environment, company_id, platform, public_id, store_id, access_token_enc, app_secret_enc)
         VALUES ($1, $2, $3, 'nuvemshop', $4, $5, $6, $7)
         ON CONFLICT (tenant_id, environment, company_id, platform) DO UPDATE SET
           store_id = EXCLUDED.store_id, access_token_enc = EXCLUDED.access_token_enc,
           app_secret_enc = EXCLUDED.app_secret_enc, updated_at = now()
         RETURNING *`,
        [
          scope.tenantId,
          scope.environment,
          input.companyId,
          input.publicId,
          input.storeId,
          input.accessTokenEnc,
          input.appSecretEnc,
        ],
      );
      return toConnection(rows[0]);
    });
  }

  deleteConnection(scope: OnlineStoreScope, id: string): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<Array<{ id: string }>>(
          `DELETE FROM ${this.table(OnlineStoreConnectionOrmEntity)} WHERE id = $1 AND tenant_id = $2 AND environment = $3 RETURNING id`,
          [id, scope.tenantId, scope.environment],
        ),
      );
      return rows.length > 0;
    });
  }

  byPublicId(
    publicId: string,
  ): Promise<
    | (OnlineStoreConnection & { accessTokenEnc: string; appSecretEnc: string })
    | null
  > {
    return runAsSystem('online-store-webhook', async () => {
      const rows = await this.dataSource.query<ConnectionRow[]>(
        `SELECT * FROM ${this.table(OnlineStoreConnectionOrmEntity)} WHERE public_id = $1`,
        [publicId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        ...toConnection(row),
        accessTokenEnc: row.access_token_enc,
        appSecretEnc: row.app_secret_enc,
      };
    });
  }

  catalog(connection: OnlineStoreConnection): Promise<CatalogProduct[]> {
    return runWithTenant(connection.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{
          id: string;
          code: string | null;
          description: string;
          ncm: string | null;
          cfop: string | null;
          unit: string | null;
        }>
      >(
        `SELECT id, code, description, ncm, cfop, unit FROM ${this.table(ServiceFavoriteOrmEntity)}
          WHERE tenant_id = $1 AND company_id = $2 AND kind = 'product'`,
        [connection.tenantId, connection.companyId],
      );
      return rows;
    });
  }

  saveOrder(
    connection: OnlineStoreConnection,
    order: MappedOrder,
  ): Promise<boolean> {
    return runWithTenant(connection.tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ id: string }>>(
        `INSERT INTO ${this.table(OnlineOrderOrmEntity)} (tenant_id, environment, company_id, connection_id, external_id, external_number,
           customer, items, shipping_cents, discount_cents, total_cents, paid_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12)
         ON CONFLICT (connection_id, external_id) DO NOTHING
         RETURNING id`,
        [
          connection.tenantId,
          connection.environment,
          connection.companyId,
          connection.id,
          order.externalId,
          order.externalNumber,
          JSON.stringify(order.customer),
          JSON.stringify(order.items),
          order.shippingCents,
          order.discountCents,
          order.totalCents,
          order.paidAt,
        ],
      );
      await this.dataSource.query(
        `UPDATE ${this.table(OnlineStoreConnectionOrmEntity)} SET last_event_at = now() WHERE id = $1 AND tenant_id = $2`,
        [connection.id, connection.tenantId],
      );
      return rows.length > 0;
    });
  }

  orders(
    scope: OnlineStoreScope,
    status: OnlineOrderStatus | undefined,
  ): Promise<OnlineOrder[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<OrderRow[]>(
        `SELECT * FROM ${this.table(OnlineOrderOrmEntity)}
          WHERE tenant_id = $1 AND environment = $2 AND ($3::varchar IS NULL OR status = $3)
          ORDER BY created_at DESC LIMIT 200`,
        [scope.tenantId, scope.environment, status ?? null],
      );
      return rows.map(toOrder);
    });
  }

  order(scope: OnlineStoreScope, id: string): Promise<OnlineOrder | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<OrderRow[]>(
        `SELECT * FROM ${this.table(OnlineOrderOrmEntity)} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [id, scope.tenantId, scope.environment],
      );
      return rows[0] ? toOrder(rows[0]) : null;
    });
  }

  setStatus(
    scope: OnlineStoreScope,
    id: string,
    status: 'pending' | 'ignored',
  ): Promise<OnlineOrder | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<OrderRow[]>(
          `UPDATE ${this.table(OnlineOrderOrmEntity)} SET status = $4, updated_at = now()
            WHERE id = $1 AND tenant_id = $2 AND environment = $3 AND status <> 'invoiced' RETURNING *`,
          [id, scope.tenantId, scope.environment, status],
        ),
      );
      return rows[0] ? toOrder(rows[0]) : null;
    });
  }

  markInvoiced(
    scope: OnlineStoreScope,
    id: string,
    documentId: string,
  ): Promise<OnlineOrder | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<OrderRow[]>(
          `UPDATE ${this.table(OnlineOrderOrmEntity)} SET status = 'invoiced', nfe_document_id = $4, updated_at = now()
            WHERE id = $1 AND tenant_id = $2 AND environment = $3 AND status <> 'invoiced' RETURNING *`,
          [id, scope.tenantId, scope.environment, documentId],
        ),
      );
      return rows[0] ? toOrder(rows[0]) : null;
    });
  }

  note(
    scope: OnlineStoreScope,
    documentId: string,
  ): Promise<{ companyId: string; status: string } | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{ company_id: string; status: string }>
      >(
        `SELECT company_id, status FROM ${this.table(NfeDocumentOrmEntity)} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [documentId, scope.tenantId, scope.environment],
      );
      return rows[0]
        ? { companyId: rows[0].company_id, status: rows[0].status }
        : null;
    });
  }
}
