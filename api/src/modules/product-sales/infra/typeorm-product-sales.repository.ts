import { Injectable } from '@nestjs/common';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { requireTenantId } from '@/infra/persistence/typeorm/tenant-scope';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import {
  lookbackStart,
  nextDay,
  PRODUCT_SALES_MAX_LINES,
  ProductSalesRepository,
  type CatalogProduct,
  type ProductSalesRow,
  type ProductSalesScope,
} from '../domain/product-sales';

const TIME_ZONE = 'America/Sao_Paulo';
/** A company with more products than this is cut: the idle list says it was. */
const CATALOG_LIMIT = 5000;

type SalesRow = {
  product_id: string | null;
  code: string;
  description: string;
  unit: string;
  sold_quantity: string;
  returned_quantity: string;
  sold_amount: string;
  returned_amount: string;
  notes: string;
  last_sold_at: Date | null;
};

/**
 * The product lines of the authorized NFC-e and NF-e of one company: sales (NFC-e, NF-e de saída
 * normal) and devoluções of customers (NF-e de entrada, finalidade 4). A complementar adds no
 * goods and is left out, and so is a cancelled note (its status is not authorized). Each line is
 * matched to the catalog the way the stock is (code, then GTIN, then description).
 */
@Injectable()
export class TypeormProductSalesRepository extends ProductSalesRepository {
  constructor(private readonly db: TypeOrmRepositoryHelper) {
    super();
  }

  private table(name: string): string {
    return this.db.manager().connection.getMetadata(name).tablePath;
  }

  rows(scope: ProductSalesScope): Promise<ProductSalesRow[]> {
    const documents = this.table('nfe_documents');
    const items = this.table('nfe_document_items');
    const products = this.table('service_favorites');
    return runWithTenant(scope.tenantId, async () => {
      requireTenantId(scope.tenantId);
      const rows = await this.db.manager().query<SalesRow[]>(
        `WITH lines AS (
           SELECT d.id AS document_id, COALESCE(d.issued_at, d.authorized_at) AS at,
                  (d.model = 55 AND d.tp_nf = 0) AS returned,
                  it.code, it.gtin, it.description, it.unit, it.quantity,
                  it.total - it.discount + it.freight + it.insurance + it.other AS amount
             FROM ${documents} d
             JOIN ${items} it ON it.document_id = d.id AND it.tenant_id = d.tenant_id
            WHERE d.tenant_id = $1 AND d.environment = $2 AND d.company_id = $3
              AND d.status = 'authorized'
              AND (d.model = 65 OR (d.tp_nf = 1 AND d.fin_nfe = 1) OR (d.tp_nf = 0 AND d.fin_nfe = 4))
              AND COALESCE(d.issued_at, d.authorized_at) >= ($4::timestamp AT TIME ZONE '${TIME_ZONE}')
              AND COALESCE(d.issued_at, d.authorized_at) < ($6::timestamp AT TIME ZONE '${TIME_ZONE}')
         ), matched AS (
           SELECT l.*, p.id AS product_id,
                  l.at >= ($5::timestamp AT TIME ZONE '${TIME_ZONE}') AS in_period
             FROM lines l
             LEFT JOIN LATERAL (
               SELECT id FROM ${products} p
                WHERE p.tenant_id = $1 AND p.company_id = $3 AND p.kind = 'product'
                  AND ((p.code <> '' AND p.code = l.code) OR (p.gtin IS NOT NULL AND p.gtin = l.gtin)
                       OR lower(p.description) = lower(l.description))
                ORDER BY (p.code <> '' AND p.code = l.code) DESC, (p.gtin IS NOT NULL AND p.gtin = l.gtin) DESC, p.created_at
                LIMIT 1
             ) p ON true
         )
         SELECT product_id,
                max(code) AS code, max(description) AS description, max(unit) AS unit,
                COALESCE(sum(quantity) FILTER (WHERE in_period AND NOT returned), 0)::text AS sold_quantity,
                COALESCE(sum(quantity) FILTER (WHERE in_period AND returned), 0)::text AS returned_quantity,
                round(COALESCE(sum(amount) FILTER (WHERE in_period AND NOT returned), 0), 2)::text AS sold_amount,
                round(COALESCE(sum(amount) FILTER (WHERE in_period AND returned), 0), 2)::text AS returned_amount,
                count(DISTINCT document_id) FILTER (WHERE in_period AND NOT returned) AS notes,
                max(at) FILTER (WHERE NOT returned) AS last_sold_at
           FROM matched
          GROUP BY product_id, CASE WHEN product_id IS NULL THEN code || '|' || lower(description) END
          ORDER BY sum(amount) FILTER (WHERE in_period AND NOT returned) DESC NULLS LAST
          LIMIT ${PRODUCT_SALES_MAX_LINES * 5}`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          lookbackStart(scope),
          scope.from,
          nextDay(scope.to),
        ],
      );
      return rows.map((row) => ({
        productId: row.product_id,
        code: row.code ?? '',
        description: row.description ?? '',
        unit: row.unit ?? '',
        soldQuantity: row.sold_quantity,
        returnedQuantity: row.returned_quantity,
        soldAmount: row.sold_amount,
        returnedAmount: row.returned_amount,
        notes: Number(row.notes),
        lastSoldAt: row.last_sold_at ? row.last_sold_at.toISOString() : null,
      }));
    });
  }

  catalog(scope: ProductSalesScope): Promise<CatalogProduct[]> {
    const products = this.table('service_favorites');
    return runWithTenant(scope.tenantId, async () => {
      requireTenantId(scope.tenantId);
      const rows = await this.db.manager().query<
        Array<{
          id: string;
          code: string | null;
          description: string;
          unit: string | null;
          stock_quantity: string | null;
          cost_price: string | null;
        }>
      >(
        `SELECT id, code, description, unit, stock_quantity::text AS stock_quantity,
                cost_price::text AS cost_price
           FROM ${products}
          WHERE tenant_id = $1 AND company_id = $2 AND kind = 'product'
          ORDER BY lower(description), id
          LIMIT ${CATALOG_LIMIT}`,
        [scope.tenantId, scope.companyId],
      );
      return rows.map((row) => ({
        id: row.id,
        code: row.code ?? '',
        description: row.description,
        unit: row.unit ?? '',
        stockQuantity: row.stock_quantity,
        costPrice: row.cost_price,
      }));
    });
  }
}
