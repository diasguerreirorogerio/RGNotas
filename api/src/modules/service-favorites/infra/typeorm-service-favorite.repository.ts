import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Decimal } from '@/shared/types/money';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { IServiceFavoriteRepository } from '../domain/service-favorite';
import type { StockAt } from '../domain/inventory';
import type {
  FavoriteKind,
  NewServiceFavorite,
  ProductPricing,
  ServiceFavorite,
  StockAdjustment,
  StockMovement,
  StockMovementKind,
} from '../domain/service-favorite';
import { ProductStockMovementOrmEntity } from './product-stock-movement.orm-entity';
import { ServiceFavoriteOrmEntity } from './service-favorite.orm-entity';

export interface ServiceFavoriteRow {
  id: string;
  tenant_id: string;
  company_id: string;
  kind: string;
  label: string;
  description: string;
  service_code: string | null;
  amount_cents: number | null;
  municipality_code: string | null;
  code: string | null;
  gtin: string | null;
  ncm: string | null;
  cest: string | null;
  cfop: string | null;
  unit: string | null;
  unit_price: string | null;
  csosn: string | null;
  origin: number | null;
  stock_quantity: string | null;
  stock_min: string | null;
  cost_price: string | null;
  created_at: Date;
}

type Row = ServiceFavoriteRow;

interface MovementRow {
  id: string;
  kind: string;
  quantity: string;
  balance_after: string;
  nfe_document_id: string | null;
  note: string | null;
  created_at: Date;
}

const LABEL_MAX = 80;

/** UPDATE ... RETURNING resolves to [rows, affected] in the pg driver. */
function updatedRows<T>(result: T[] | [T[], number]): T[] {
  return (Array.isArray(result[0]) ? result[0] : result) as T[];
}

/** Maps a row of service_favorites to the domain object. */
export function serviceFavoriteFromRow(
  row: ServiceFavoriteRow,
): ServiceFavorite {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    companyId: row.company_id,
    kind: row.kind === 'product' ? 'product' : 'service',
    label: row.label,
    description: row.description,
    serviceCode: row.service_code,
    amountCents: row.amount_cents,
    municipalityCode: row.municipality_code,
    code: row.code,
    gtin: row.gtin,
    ncm: row.ncm,
    cest: row.cest,
    cfop: row.cfop,
    unit: row.unit,
    unitPrice: row.unit_price === null ? null : Number(row.unit_price),
    costPrice: row.cost_price === null ? null : Number(row.cost_price),
    csosn: row.csosn,
    origin: row.origin,
    stockQuantity:
      row.stock_quantity === null ? null : Number(row.stock_quantity),
    stockMin: row.stock_min === null ? null : Number(row.stock_min),
    createdAt: row.created_at,
  };
}

@Injectable()
export class TypeOrmServiceFavoriteRepository implements IServiceFavoriteRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Schema-qualified: production connections have no search_path. */
  private table(): string {
    return this.dataSource.getMetadata(ServiceFavoriteOrmEntity).tablePath;
  }

  private movements(): string {
    return this.dataSource.getMetadata(ProductStockMovementOrmEntity).tablePath;
  }

  list(
    companyId: string,
    tenantId: string,
    kind: FavoriteKind = 'service',
  ): Promise<ServiceFavorite[]> {
    const order =
      kind === 'product' ? 'lower(description), id' : 'created_at, id';
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.manager.query<Row[]>(
        `SELECT * FROM ${this.table()} WHERE company_id = $1 AND tenant_id = $2 AND kind = $3 ORDER BY ${order}`,
        [companyId, tenantId, kind],
      );
      return rows.map((row) => this.toDomain(row));
    });
  }

  create(
    companyId: string,
    tenantId: string,
    input: NewServiceFavorite,
  ): Promise<ServiceFavorite> {
    if (input.kind === 'product')
      return this.saveProduct(companyId, tenantId, input);
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.manager.query<Row[]>(
        `INSERT INTO ${this.table()} (tenant_id, company_id, label, description, service_code, amount_cents, municipality_code) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [
          tenantId,
          companyId,
          input.label,
          input.description,
          input.serviceCode ?? null,
          input.amountCents ?? null,
          input.municipalityCode ?? null,
        ],
      );
      return this.toDomain(rows[0]);
    });
  }

  private saveProduct(
    companyId: string,
    tenantId: string,
    input: NewServiceFavorite,
  ): Promise<ServiceFavorite> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.upsertProduct(
        this.dataSource.manager,
        companyId,
        tenantId,
        input,
      );
      return this.toDomain(rows[0]);
    });
  }

  saveProducts(
    companyId: string,
    tenantId: string,
    inputs: NewServiceFavorite[],
  ): Promise<{ created: number; updated: number }> {
    return runWithTenant(tenantId, () =>
      this.dataSource.transaction(async (manager) => {
        let created = 0;
        for (const input of inputs) {
          const rows = await this.upsertProduct(
            manager,
            companyId,
            tenantId,
            input,
          );
          if (rows[0].inserted) created += 1;
          if (input.stockAdd) await this.addPurchase(manager, rows[0], input);
        }
        return { created, updated: inputs.length - created };
      }),
    );
  }

  /** `inserted` tells a new row (xmax 0) from one the conflict updated. */
  private upsertProduct(
    manager: EntityManager,
    companyId: string,
    tenantId: string,
    input: NewServiceFavorite,
  ): Promise<Array<Row & { inserted: boolean }>> {
    return manager.query<Array<Row & { inserted: boolean }>>(
      `INSERT INTO ${this.table()} AS f (tenant_id, company_id, kind, label, description, code, gtin, ncm, cest, cfop, unit, unit_price, csosn, origin, cost_price)
       VALUES ($1, $2, 'product', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (company_id, (lower(description))) WHERE kind = 'product' DO UPDATE SET
         label = EXCLUDED.label, code = EXCLUDED.code, gtin = EXCLUDED.gtin, ncm = EXCLUDED.ncm, cest = EXCLUDED.cest,
         cfop = EXCLUDED.cfop, unit = EXCLUDED.unit, unit_price = EXCLUDED.unit_price, csosn = EXCLUDED.csosn, origin = EXCLUDED.origin,
         cost_price = COALESCE(EXCLUDED.cost_price, f.cost_price)
       RETURNING *, (xmax = 0) AS inserted`,
      [
        tenantId,
        companyId,
        input.description.slice(0, LABEL_MAX),
        input.description,
        input.code ?? '',
        input.gtin ?? null,
        input.ncm ?? null,
        input.cest ?? null,
        input.cfop ?? null,
        input.unit ?? 'UN',
        input.unitPrice ?? null,
        input.csosn ?? null,
        input.origin ?? null,
        input.costPrice ?? null,
      ],
    );
  }

  /** A purchase adds to the stock and starts tracking a product that was not tracked. */
  private async addPurchase(
    manager: EntityManager,
    product: Row,
    input: NewServiceFavorite,
  ): Promise<void> {
    const updated = updatedRows(
      await manager.query<Array<{ stock_quantity: string }>>(
        `UPDATE ${this.table()} SET stock_quantity = COALESCE(stock_quantity, 0) + $2 WHERE id = $1 RETURNING stock_quantity`,
        [product.id, input.stockAdd],
      ),
    );
    await this.record(manager, product, 'purchase', input.stockAdd ?? 0, {
      balance: updated[0].stock_quantity,
      note: input.stockNote ?? null,
    });
  }

  private record(
    manager: EntityManager,
    product: Pick<Row, 'id' | 'tenant_id' | 'company_id'>,
    kind: StockMovementKind,
    quantity: number | string,
    extra: { balance: string; note: string | null },
  ): Promise<unknown> {
    return manager.query(
      `INSERT INTO ${this.movements()} (tenant_id, company_id, product_id, kind, quantity, balance_after, note) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        product.tenant_id,
        product.company_id,
        product.id,
        kind,
        quantity,
        extra.balance,
        extra.note?.slice(0, 200) ?? null,
      ],
    );
  }

  adjustStock(
    id: string,
    companyId: string,
    tenantId: string,
    adjustment: StockAdjustment,
  ): Promise<ServiceFavorite | null> {
    return runWithTenant(tenantId, () =>
      this.dataSource.transaction(async (manager) => {
        const found = await manager.query<Row[]>(
          `SELECT * FROM ${this.table()} WHERE id = $1 AND company_id = $2 AND tenant_id = $3 AND kind = 'product' FOR UPDATE`,
          [id, companyId, tenantId],
        );
        if (found.length === 0) return null;
        const before = found[0];
        const quantity = adjustment.quantity;
        const after = updatedRows(
          await manager.query<Row[]>(
            `UPDATE ${this.table()} SET stock_quantity = $2, stock_min = $3 WHERE id = $1 RETURNING *`,
            [id, quantity, quantity === null ? null : adjustment.min],
          ),
        )[0];
        const delta =
          quantity === null
            ? new Decimal(0)
            : new Decimal(quantity).minus(before.stock_quantity ?? 0);
        // A count that changes the quantity (or starts tracking) leaves a movement.
        if (
          quantity !== null &&
          (!delta.isZero() || before.stock_quantity === null)
        )
          await this.record(manager, after, 'adjustment', delta.toFixed(4), {
            balance: after.stock_quantity ?? '0',
            note: adjustment.note,
          });
        return this.toDomain(after);
      }),
    );
  }

  setPricing(
    id: string,
    companyId: string,
    tenantId: string,
    pricing: ProductPricing,
  ): Promise<ServiceFavorite | null> {
    return runWithTenant(tenantId, async () => {
      const rows = updatedRows(
        await this.dataSource.manager.query<Row[]>(
          `UPDATE ${this.table()} SET cost_price = $4, unit_price = $5
           WHERE id = $1 AND company_id = $2 AND tenant_id = $3 AND kind = 'product' RETURNING *`,
          [id, companyId, tenantId, pricing.costPrice, pricing.unitPrice],
        ),
      );
      return rows.length === 0 ? null : this.toDomain(rows[0]);
    });
  }

  stockAt(
    companyId: string,
    tenantId: string,
    until: Date,
  ): Promise<StockAt[]> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.manager.query<
        Array<Row & { balance_at: string }>
      >(
        `SELECT f.*, m.balance_after AS balance_at
         FROM ${this.table()} f
         JOIN LATERAL (
           SELECT balance_after FROM ${this.movements()}
           WHERE product_id = f.id AND tenant_id = f.tenant_id AND created_at < $3
           ORDER BY created_at DESC, id DESC LIMIT 1
         ) m ON true
         WHERE f.company_id = $1 AND f.tenant_id = $2 AND f.kind = 'product'
           AND f.stock_quantity IS NOT NULL
         ORDER BY lower(f.description), f.id`,
        [companyId, tenantId, until],
      );
      return rows.map((row) => ({
        product: this.toDomain(row),
        quantity: Number(row.balance_at),
      }));
    });
  }

  stockMovements(
    id: string,
    companyId: string,
    tenantId: string,
    limit: number,
  ): Promise<StockMovement[] | null> {
    return runWithTenant(tenantId, async () => {
      const found = await this.dataSource.manager.query<Array<{ id: string }>>(
        `SELECT id FROM ${this.table()} WHERE id = $1 AND company_id = $2 AND tenant_id = $3 AND kind = 'product'`,
        [id, companyId, tenantId],
      );
      if (found.length === 0) return null;
      const rows = await this.dataSource.manager.query<MovementRow[]>(
        `SELECT id, kind, quantity, balance_after, nfe_document_id, note, created_at FROM ${this.movements()}
         WHERE product_id = $1 AND tenant_id = $2 ORDER BY created_at DESC, id DESC LIMIT $3`,
        [id, tenantId, limit],
      );
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind as StockMovementKind,
        quantity: Number(row.quantity),
        balanceAfter: Number(row.balance_after),
        nfeDocumentId: row.nfe_document_id,
        note: row.note,
        createdAt: row.created_at,
      }));
    });
  }

  delete(id: string, companyId: string, tenantId: string): Promise<boolean> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.manager.query<Array<{ id: string }>>(
        `DELETE FROM ${this.table()} WHERE id = $1 AND company_id = $2 AND tenant_id = $3 RETURNING id`,
        [id, companyId, tenantId],
      );
      // DELETE ... RETURNING resolves to [rows, affected] in the pg driver.
      const list = (Array.isArray(rows[0]) ? rows[0] : rows) as unknown[];
      return list.length > 0;
    });
  }

  private toDomain(row: Row): ServiceFavorite {
    return serviceFavoriteFromRow(row);
  }
}
