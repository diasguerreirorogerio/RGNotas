import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { ServiceFavoriteOrmEntity } from '@/modules/service-favorites/infra/service-favorite.orm-entity';
import {
  PriceRulesRepository,
  type PriceRule,
  type PriceRuleInput,
  type PriceRuleScope,
} from '../domain/price-rule';
import { ProductPriceRuleOrmEntity } from './product-price-rule.orm-entity';

interface Row {
  product_id: string;
  wholesale_price: string | null;
  wholesale_min_quantity: string | null;
  promo_price: string | null;
  promo_starts_on: string | null;
  promo_ends_on: string | null;
}

const COLUMNS = `product_id, wholesale_price::text AS wholesale_price, wholesale_min_quantity::text AS wholesale_min_quantity,
  promo_price::text AS promo_price, to_char(promo_starts_on, 'YYYY-MM-DD') AS promo_starts_on,
  to_char(promo_ends_on, 'YYYY-MM-DD') AS promo_ends_on`;

/** `"9.9000"` → `"9.9"`: the numeric text without trailing zeros. */
const trim = (value: string | null): string | null =>
  value === null ? null : String(Number(value));

function toRule(row: Row): PriceRule {
  return {
    productId: row.product_id,
    wholesalePrice: trim(row.wholesale_price),
    wholesaleMinQuantity: trim(row.wholesale_min_quantity),
    promoPrice: trim(row.promo_price),
    promoStartsOn: row.promo_starts_on,
    promoEndsOn: row.promo_ends_on,
  };
}

@Injectable()
export class TypeormPriceRulesRepository extends PriceRulesRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(): string {
    return this.dataSource.getMetadata(ProductPriceRuleOrmEntity).tablePath;
  }

  private products(): string {
    return this.dataSource.getMetadata(ServiceFavoriteOrmEntity).tablePath;
  }

  list(scope: PriceRuleScope): Promise<PriceRule[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<Row[]>(
        `SELECT ${COLUMNS} FROM ${this.table()} WHERE tenant_id = $1 AND company_id = $2`,
        [scope.tenantId, scope.companyId],
      );
      return rows.map(toRule);
    });
  }

  save(
    scope: PriceRuleScope,
    productId: string,
    input: PriceRuleInput,
  ): Promise<PriceRule | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<Row[]>(
        `INSERT INTO ${this.table()} (product_id, tenant_id, company_id, wholesale_price, wholesale_min_quantity, promo_price, promo_starts_on, promo_ends_on)
         SELECT p.id, p.tenant_id, p.company_id, $4::numeric, $5::numeric, $6::numeric, $7::date, $8::date
           FROM ${this.products()} p
          WHERE p.tenant_id = $1 AND p.company_id = $2 AND p.id = $3 AND p.kind = 'product'
         ON CONFLICT (product_id) DO UPDATE SET
           wholesale_price = EXCLUDED.wholesale_price, wholesale_min_quantity = EXCLUDED.wholesale_min_quantity,
           promo_price = EXCLUDED.promo_price, promo_starts_on = EXCLUDED.promo_starts_on,
           promo_ends_on = EXCLUDED.promo_ends_on, updated_at = now()
         RETURNING ${COLUMNS}`,
        [
          scope.tenantId,
          scope.companyId,
          productId,
          input.wholesalePrice,
          input.wholesaleMinQuantity,
          input.promoPrice,
          input.promoStartsOn,
          input.promoEndsOn,
        ],
      );
      return rows[0] ? toRule(rows[0]) : null;
    });
  }

  remove(scope: PriceRuleScope, productId: string): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<
        Array<{ found: boolean }>
      >(
        `WITH gone AS (
           DELETE FROM ${this.table()} WHERE tenant_id = $1 AND company_id = $2 AND product_id = $3
         )
         SELECT EXISTS (
           SELECT 1 FROM ${this.products()} WHERE tenant_id = $1 AND company_id = $2 AND id = $3 AND kind = 'product'
         ) AS found`,
        [scope.tenantId, scope.companyId, productId],
      );
      return rows[0]?.found === true;
    });
  }
}
