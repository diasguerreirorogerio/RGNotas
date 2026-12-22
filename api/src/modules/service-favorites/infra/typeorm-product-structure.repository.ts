import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { ProductStructureRepository } from '../domain/product-structure';
import type {
  KitComponent,
  ProductStructure,
  ProductVariant,
} from '../domain/product-structure';
import type { ServiceFavorite } from '../domain/service-favorite';
import { ProductKitItemOrmEntity } from './product-kit-item.orm-entity';
import { ServiceFavoriteOrmEntity } from './service-favorite.orm-entity';
import { serviceFavoriteFromRow } from './typeorm-service-favorite.repository';
import type { ServiceFavoriteRow } from './typeorm-service-favorite.repository';

const LABEL_MAX = 80;

interface KitRow {
  kit_id: string;
  component_id: string;
  quantity: string;
}

interface VariantRow {
  id: string;
  variant_of: string;
  variant: string | null;
}

function kitFromRow(row: KitRow): KitComponent {
  return {
    kitId: row.kit_id,
    componentId: row.component_id,
    quantity: Number(row.quantity),
  };
}

@Injectable()
export class TypeOrmProductStructureRepository extends ProductStructureRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  /** Schema-qualified: production connections have no search_path. */
  private products(): string {
    return this.dataSource.getMetadata(ServiceFavoriteOrmEntity).tablePath;
  }

  private kitItems(): string {
    return this.dataSource.getMetadata(ProductKitItemOrmEntity).tablePath;
  }

  structure(companyId: string, tenantId: string): Promise<ProductStructure> {
    return runWithTenant(tenantId, async () => {
      const variants = await this.dataSource.manager.query<VariantRow[]>(
        `SELECT id, variant_of, variant FROM ${this.products()}
         WHERE company_id = $1 AND tenant_id = $2 AND kind = 'product' AND variant_of IS NOT NULL
         ORDER BY variant_of, created_at, id`,
        [companyId, tenantId],
      );
      const kits = await this.dataSource.manager.query<KitRow[]>(
        `SELECT kit_id, component_id, quantity FROM ${this.kitItems()}
         WHERE company_id = $1 AND tenant_id = $2 ORDER BY kit_id, created_at, id`,
        [companyId, tenantId],
      );
      return {
        variants: variants.map((row) => ({
          id: row.id,
          variantOf: row.variant_of,
          variant: row.variant ?? '',
        })),
        kits: kits.map(kitFromRow),
      };
    });
  }

  product(
    id: string,
    companyId: string,
    tenantId: string,
  ): Promise<(ServiceFavorite & { variantOf: string | null }) | null> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.manager.query<
        Array<ServiceFavoriteRow & { variant_of: string | null }>
      >(
        `SELECT * FROM ${this.products()} WHERE id = $1 AND company_id = $2 AND tenant_id = $3 AND kind = 'product'`,
        [id, companyId, tenantId],
      );
      const row = rows[0];
      if (!row) return null;
      return { ...serviceFavoriteFromRow(row), variantOf: row.variant_of };
    });
  }

  existing(
    ids: string[],
    companyId: string,
    tenantId: string,
  ): Promise<string[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.manager.query<Array<{ id: string }>>(
        `SELECT id FROM ${this.products()} WHERE id = ANY($1::uuid[]) AND company_id = $2 AND tenant_id = $3 AND kind = 'product'`,
        [ids, companyId, tenantId],
      );
      return rows.map((row) => row.id);
    });
  }

  createVariants(
    product: ServiceFavorite,
    variants: Array<{ label: string; description: string; code: string }>,
  ): Promise<ProductVariant[]> {
    return runWithTenant(product.tenantId, () =>
      this.dataSource.transaction(async (manager) => {
        const saved: ProductVariant[] = [];
        // clock_timestamp keeps the order typed, since now() is the same for the whole transaction.
        for (const variant of variants) {
          // A description already saved is linked to the product, keeping its own code, price and stock.
          const rows = await manager.query<VariantRow[]>(
            `INSERT INTO ${this.products()} AS f (tenant_id, company_id, kind, label, description, code, gtin, ncm, cest, cfop, unit, unit_price, csosn, origin, cost_price, variant_of, variant, created_at)
             VALUES ($1, $2, 'product', $3, $4, $5, NULL, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, clock_timestamp())
             ON CONFLICT (company_id, (lower(description))) WHERE kind = 'product' DO UPDATE SET
               variant_of = EXCLUDED.variant_of, variant = EXCLUDED.variant
             RETURNING id, variant_of, variant`,
            [
              product.tenantId,
              product.companyId,
              variant.description.slice(0, LABEL_MAX),
              variant.description,
              variant.code,
              product.ncm,
              product.cest,
              product.cfop,
              product.unit ?? 'UN',
              product.unitPrice,
              product.csosn,
              product.origin,
              product.costPrice,
              product.id,
              variant.label,
            ],
          );
          const row = rows[0];
          saved.push({
            id: row.id,
            variantOf: row.variant_of,
            variant: row.variant ?? variant.label,
          });
        }
        return saved;
      }),
    );
  }

  setKit(
    kitId: string,
    companyId: string,
    tenantId: string,
    items: Array<{ componentId: string; quantity: number }>,
  ): Promise<KitComponent[]> {
    return runWithTenant(tenantId, () =>
      this.dataSource.transaction(async (manager) => {
        await manager.query(
          `DELETE FROM ${this.kitItems()} WHERE kit_id = $1 AND company_id = $2 AND tenant_id = $3`,
          [kitId, companyId, tenantId],
        );
        const saved: KitComponent[] = [];
        for (const item of items) {
          const rows = await manager.query<KitRow[]>(
            `INSERT INTO ${this.kitItems()} (tenant_id, company_id, kit_id, component_id, quantity, created_at)
             VALUES ($1, $2, $3, $4, $5, clock_timestamp()) RETURNING kit_id, component_id, quantity`,
            [tenantId, companyId, kitId, item.componentId, item.quantity],
          );
          saved.push(kitFromRow(rows[0]));
        }
        return saved;
      }),
    );
  }
}
