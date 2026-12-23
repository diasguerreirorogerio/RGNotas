import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityTarget, ObjectLiteral } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import type { CustomerAddress } from '@/modules/invoice/domain/customer-directory';
import { CustomerOrmEntity } from '@/modules/invoice/infra/customer.orm-entity';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import { ProductOrderOrmEntity } from '@/modules/product-orders/infra/product-order.orm-entity';
import { InvoiceReceivableOrmEntity } from '@/modules/receivables/infra/invoice-receivable.orm-entity';
import { SalespersonOrmEntity } from '@/modules/salespeople/infra/salesperson.orm-entity';
import { ServiceFavoriteOrmEntity } from '@/modules/service-favorites/infra/service-favorite.orm-entity';
import {
  FieldSalesRepository,
  type CatalogProduct,
  type CustomerAssignment,
  type CustomerInput,
  type FieldCustomer,
  type FieldSalesScope,
  type ProductPhoto,
  type SalesCompany,
  type TeamActivity,
  type UsualProduct,
  type Visit,
  type VisitOutcome,
} from '../domain/field-sales';
import {
  ProductPhotoOrmEntity,
  SalespersonCustomerOrmEntity,
  SalespersonVisitOrmEntity,
} from './field-sales.orm-entity';

const number = (value: string | null): number | null =>
  value === null ? null : Number(value);

interface CustomerRow {
  tax_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: CustomerAddress | null;
  salesperson_id: string | null;
  weekdays: number | null;
  position: number | null;
  last_purchase_at: Date | null;
  overdue_cents: string | null;
  overdue_since: string | null;
  usual: UsualProduct[] | null;
}

@Injectable()
export class TypeormFieldSalesRepository extends FieldSalesRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(entity: EntityTarget<ObjectLiteral>): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  /** The customer `taxId` is in the portfolio of another person, in another company of the account. */
  private heldElsewhereSql(
    taxId: string,
    $: { tenant: string; environment: string; company: string; person: string },
  ): string {
    const people = this.table(SalespersonOrmEntity);
    return `(EXISTS (
        SELECT 1 FROM ${this.table(SalespersonCustomerOrmEntity)} o
          JOIN ${people} p ON p.id = o.salesperson_id AND p.tenant_id = o.tenant_id
         WHERE o.tenant_id = ${$.tenant} AND o.environment = ${$.environment} AND o.tax_id = ${taxId}
           AND o.company_id <> ${$.company}::uuid
           AND p.member_email IS DISTINCT FROM (SELECT me.member_email FROM ${people} me WHERE me.id = ${$.person}::uuid AND me.tenant_id = ${$.tenant})
      ) AND NOT EXISTS (
        SELECT 1 FROM ${this.table(NfeDocumentOrmEntity)} d
         WHERE d.tenant_id = ${$.tenant} AND d.environment = ${$.environment} AND d.company_id = ${$.company}::uuid
           AND d.status IN ('authorized', 'contingency_pending') AND d.recipient->>'taxId' = ${taxId}
      ))`;
  }

  heldElsewhere(
    scope: FieldSalesScope,
    taxId: string,
    salespersonId: string,
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ held: boolean }>>(
        `SELECT ${this.heldElsewhereSql('$4::varchar', { tenant: '$1', environment: '$2', company: '$3', person: '$5' })} AS held`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          taxId,
          salespersonId,
        ],
      );
      return rows[0]?.held === true;
    });
  }

  companies(
    scope: Omit<FieldSalesScope, 'companyId'>,
    memberEmail: string | null,
  ): Promise<SalesCompany[]> {
    return runWithTenant(scope.tenantId, () =>
      this.dataSource.query<SalesCompany[]>(
        `SELECT c.id, COALESCE(NULLIF(c.trade_name, ''), c.legal_name) AS name
           FROM ${this.table(CompanyOrmEntity)} c
          WHERE c.tenant_id = $1 AND c.environment = $2 AND c.deleted_at IS NULL
            AND ($3::varchar IS NULL OR EXISTS (
              SELECT 1 FROM ${this.table(SalespersonOrmEntity)} p
               WHERE p.company_id = c.id AND p.tenant_id = c.tenant_id AND p.environment = c.environment
                 AND p.active AND p.member_email = $3))
          ORDER BY 2, 1 LIMIT 500`,
        [scope.tenantId, scope.environment, memberEmail],
      ),
    );
  }

  products(scope: FieldSalesScope): Promise<CatalogProduct[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<
          Omit<
            CatalogProduct,
            'unitPrice' | 'stockQuantity' | 'stockMin' | 'photo'
          > & {
            unit_price: string | null;
            stock_quantity: string | null;
            stock_min: string | null;
            photo: string | null;
          }
        >
      >(
        `SELECT p.id, p.code, p.gtin, p.description, p.ncm, p.cfop, p.unit, p.unit_price, p.stock_quantity, p.stock_min, f.version AS photo
           FROM ${this.table(ServiceFavoriteOrmEntity)} p
           LEFT JOIN ${this.table(ProductPhotoOrmEntity)} f ON f.product_id = p.id AND f.tenant_id = p.tenant_id
          WHERE p.company_id = $1 AND p.tenant_id = $2 AND p.kind = 'product'
          ORDER BY lower(p.description), p.id`,
        [scope.companyId, scope.tenantId],
      );
      return rows.map(({ unit_price, stock_quantity, stock_min, ...row }) => ({
        ...row,
        unitPrice: number(unit_price),
        stockQuantity: number(stock_quantity),
        stockMin: number(stock_min),
      }));
    });
  }

  customers(
    scope: FieldSalesScope,
    today: string,
    visibleTo: string | null,
  ): Promise<FieldCustomer[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<CustomerRow[]>(
        `WITH orders AS (
           SELECT customer->>'taxId' AS tax_id, created_at, items
             FROM ${this.table(ProductOrderOrmEntity)}
            WHERE tenant_id = $1 AND environment = $2 AND company_id = $3
              AND status <> 'declined' AND customer->>'taxId' IS NOT NULL
         ), notes AS (
           SELECT recipient->>'taxId' AS tax_id, max(COALESCE(authorized_at, created_at)) AS at
             FROM ${this.table(NfeDocumentOrmEntity)}
            WHERE tenant_id = $1 AND environment = $2 AND company_id = $3
              AND status IN ('authorized', 'contingency_pending') AND recipient->>'taxId' IS NOT NULL
              AND tp_nf = 1 AND fin_nfe = 1
            GROUP BY 1
         ), bought AS (
           SELECT tax_id, max(created_at) AS at FROM orders GROUP BY 1
         ), lines AS (
           SELECT o.tax_id, i->>'productId' AS product_id, count(*) AS times,
                  (array_agg((i->>'quantity')::numeric ORDER BY o.created_at DESC))[1] AS last_quantity
             FROM orders o CROSS JOIN LATERAL jsonb_array_elements(o.items) i
            WHERE o.created_at > now() - interval '180 days' AND i->>'productId' IS NOT NULL
            GROUP BY 1, 2
         ), ranked AS (
           SELECT *, row_number() OVER (PARTITION BY tax_id ORDER BY times DESC, product_id) AS rank FROM lines
         ), usual AS (
           SELECT tax_id, jsonb_agg(jsonb_build_object('productId', product_id, 'times', times, 'lastQuantity', last_quantity) ORDER BY rank) AS items
             FROM ranked WHERE rank <= 12 GROUP BY 1
         ), overdue AS (
           SELECT customer_tax_id AS tax_id, sum(amount_cents) AS cents, min(due_date)::text AS since
             FROM ${this.table(InvoiceReceivableOrmEntity)}
            WHERE tenant_id = $1 AND environment = $2 AND company_id = $3
              AND status = 'open' AND due_date < $4::date AND customer_tax_id IS NOT NULL
            GROUP BY 1
         )
         SELECT c.tax_id, c.name, c.email, c.phone, c.address, a.salesperson_id, a.weekdays, a.position,
                GREATEST(b.at, n.at) AS last_purchase_at, v.cents AS overdue_cents, v.since AS overdue_since, u.items AS usual
           FROM ${this.table(CustomerOrmEntity)} c
           LEFT JOIN ${this.table(SalespersonCustomerOrmEntity)} a ON a.company_id = $3 AND a.tax_id = c.tax_id AND a.tenant_id = c.tenant_id
           LEFT JOIN bought b ON b.tax_id = c.tax_id
           LEFT JOIN notes n ON n.tax_id = c.tax_id
           LEFT JOIN usual u ON u.tax_id = c.tax_id
           LEFT JOIN overdue v ON v.tax_id = c.tax_id
          WHERE c.tenant_id = $1 AND c.environment = $2
            AND ($5::uuid IS NULL OR a.salesperson_id = $5
              OR (a.salesperson_id IS NULL AND NOT ${this.heldElsewhereSql('c.tax_id', { tenant: '$1', environment: '$2', company: '$3', person: '$5' })}))
          ORDER BY lower(c.name), c.tax_id
          LIMIT 20000`,
        [scope.tenantId, scope.environment, scope.companyId, today, visibleTo],
      );
      return rows.map((row) => ({
        taxId: row.tax_id,
        name: row.name,
        email: row.email,
        phone: row.phone,
        address: row.address,
        salespersonId: row.salesperson_id,
        weekdays: row.weekdays ?? 0,
        position: row.position ?? 0,
        lastPurchaseAt: row.last_purchase_at?.toISOString() ?? null,
        overdueCents: Number(row.overdue_cents ?? 0),
        overdueSince: row.overdue_since,
        usual: row.usual ?? [],
      }));
    });
  }

  assignment(
    scope: FieldSalesScope,
    taxId: string,
  ): Promise<CustomerAssignment | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{ salesperson_id: string; weekdays: number; position: number }>
      >(
        `SELECT salesperson_id, weekdays, position FROM ${this.table(SalespersonCustomerOrmEntity)}
          WHERE company_id = $1 AND tax_id = $2 AND tenant_id = $3`,
        [scope.companyId, taxId, scope.tenantId],
      );
      return rows[0]
        ? {
            salespersonId: rows[0].salesperson_id,
            weekdays: rows[0].weekdays,
            position: rows[0].position,
          }
        : null;
    });
  }

  assign(
    scope: FieldSalesScope,
    taxId: string,
    input: CustomerAssignment,
    onlyIfFree = false,
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const table = this.table(SalespersonCustomerOrmEntity);
      if (input.salespersonId === null) {
        await this.dataSource.query(
          `DELETE FROM ${table} WHERE company_id = $1 AND tax_id = $2 AND tenant_id = $3`,
          [scope.companyId, taxId, scope.tenantId],
        );
        return true;
      }
      const rows = await this.dataSource.query<Array<{ tax_id: string }>>(
        `INSERT INTO ${table} (company_id, tax_id, tenant_id, environment, salesperson_id, weekdays, position)
         SELECT p.company_id, c.tax_id, p.tenant_id, p.environment, p.id, $6::smallint, $7::smallint
           FROM ${this.table(SalespersonOrmEntity)} p
           JOIN ${this.table(CustomerOrmEntity)} c ON c.tenant_id = p.tenant_id AND c.environment = p.environment
          WHERE p.id = $5 AND p.company_id = $1 AND p.tenant_id = $3 AND p.environment = $4 AND c.tax_id = $2
         ON CONFLICT (company_id, tax_id) DO UPDATE SET
           salesperson_id = EXCLUDED.salesperson_id, weekdays = EXCLUDED.weekdays,
           position = EXCLUDED.position, updated_at = now()
         WHERE NOT $8::boolean OR ${table}.salesperson_id = EXCLUDED.salesperson_id
         RETURNING tax_id`,
        [
          scope.companyId,
          taxId,
          scope.tenantId,
          scope.environment,
          input.salespersonId,
          input.weekdays,
          input.position,
          onlyIfFree,
        ],
      );
      return rows.length > 0;
    });
  }

  saveCustomer(scope: FieldSalesScope, input: CustomerInput): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ inserted: boolean }>>(
        `INSERT INTO ${this.table(CustomerOrmEntity)} AS saved (tenant_id, environment, tax_id, name, email, phone, address)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
         ON CONFLICT (tenant_id, environment, tax_id) DO UPDATE SET
           name = EXCLUDED.name,
           email = COALESCE(EXCLUDED.email, saved.email),
           phone = COALESCE(EXCLUDED.phone, saved.phone),
           address = COALESCE(EXCLUDED.address, saved.address),
           updated_at = now()
         RETURNING (xmax = 0) AS inserted`,
        [
          scope.tenantId,
          scope.environment,
          input.taxId,
          input.name,
          input.email,
          input.phone,
          input.address ? JSON.stringify(input.address) : null,
        ],
      );
      return rows[0]?.inserted === true;
    });
  }

  saveVisit(scope: FieldSalesScope, visit: Visit): Promise<void> {
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `INSERT INTO ${this.table(SalespersonVisitOrmEntity)}
           (id, tenant_id, environment, company_id, salesperson_id, customer_tax_id, customer_name, outcome, note, visited_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT DO NOTHING`,
        [
          visit.id,
          scope.tenantId,
          scope.environment,
          scope.companyId,
          visit.salespersonId,
          visit.customerTaxId,
          visit.customerName,
          visit.outcome,
          visit.note,
          visit.visitedAt,
        ],
      );
    });
  }

  visits(
    scope: FieldSalesScope,
    from: Date,
    to: Date,
    salespersonId: string | null,
  ): Promise<Visit[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{
          id: string;
          salesperson_id: string;
          customer_tax_id: string | null;
          customer_name: string;
          outcome: VisitOutcome;
          note: string | null;
          visited_at: Date;
        }>
      >(
        `SELECT id, salesperson_id, customer_tax_id, customer_name, outcome, note, visited_at
           FROM ${this.table(SalespersonVisitOrmEntity)}
          WHERE tenant_id = $1 AND environment = $2 AND company_id = $3
            AND visited_at >= $4 AND visited_at < $5 AND ($6::uuid IS NULL OR salesperson_id = $6)
          ORDER BY visited_at DESC LIMIT 1000`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          from,
          to,
          salespersonId,
        ],
      );
      return rows.map((row) => ({
        id: row.id,
        salespersonId: row.salesperson_id,
        customerTaxId: row.customer_tax_id,
        customerName: row.customer_name,
        outcome: row.outcome,
        note: row.note,
        visitedAt: row.visited_at,
      }));
    });
  }

  activity(
    scope: FieldSalesScope,
    from: Date,
    to: Date,
  ): Promise<TeamActivity[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{
          id: string;
          orders: string | null;
          sold: string | null;
          visits: string | null;
          customers: string | null;
        }>
      >(
        `SELECT p.id, o.orders, o.sold, v.visits, c.customers
           FROM ${this.table(SalespersonOrmEntity)} p
           LEFT JOIN (SELECT salesperson_id, count(*) AS orders, sum(total_cents) AS sold
                        FROM ${this.table(ProductOrderOrmEntity)}
                       WHERE tenant_id = $1 AND created_at >= $4 AND created_at < $5 AND status <> 'declined'
                       GROUP BY 1) o ON o.salesperson_id = p.id
           LEFT JOIN (SELECT salesperson_id, count(*) AS visits
                        FROM ${this.table(SalespersonVisitOrmEntity)}
                       WHERE tenant_id = $1 AND visited_at >= $4 AND visited_at < $5
                       GROUP BY 1) v ON v.salesperson_id = p.id
           LEFT JOIN (SELECT salesperson_id, count(*) AS customers
                        FROM ${this.table(SalespersonCustomerOrmEntity)} WHERE tenant_id = $1
                       GROUP BY 1) c ON c.salesperson_id = p.id
          WHERE p.tenant_id = $1 AND p.environment = $2 AND p.company_id = $3`,
        [scope.tenantId, scope.environment, scope.companyId, from, to],
      );
      return rows.map((row) => ({
        salespersonId: row.id,
        orders: Number(row.orders ?? 0),
        soldCents: Number(row.sold ?? 0),
        visits: Number(row.visits ?? 0),
        customers: Number(row.customers ?? 0),
      }));
    });
  }

  photo(
    scope: FieldSalesScope,
    productId: string,
  ): Promise<ProductPhoto | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<ProductPhoto[]>(
        `SELECT mime, content, version FROM ${this.table(ProductPhotoOrmEntity)}
          WHERE product_id = $1 AND company_id = $2 AND tenant_id = $3`,
        [productId, scope.companyId, scope.tenantId],
      );
      return rows[0] ?? null;
    });
  }

  savePhoto(
    scope: FieldSalesScope,
    productId: string,
    photo: ProductPhoto,
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ product_id: string }>>(
        `INSERT INTO ${this.table(ProductPhotoOrmEntity)} (product_id, tenant_id, company_id, mime, content, version)
         SELECT id, tenant_id, company_id, $4::varchar, $5::bytea, $6::varchar
           FROM ${this.table(ServiceFavoriteOrmEntity)}
          WHERE id = $1 AND company_id = $2 AND tenant_id = $3 AND kind = 'product'
         ON CONFLICT (product_id) DO UPDATE SET
           mime = EXCLUDED.mime, content = EXCLUDED.content, version = EXCLUDED.version, updated_at = now()
         RETURNING product_id`,
        [
          productId,
          scope.companyId,
          scope.tenantId,
          photo.mime,
          photo.content,
          photo.version,
        ],
      );
      return rows.length > 0;
    });
  }

  removePhoto(scope: FieldSalesScope, productId: string): Promise<void> {
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `DELETE FROM ${this.table(ProductPhotoOrmEntity)} WHERE product_id = $1 AND company_id = $2 AND tenant_id = $3`,
        [productId, scope.companyId, scope.tenantId],
      );
    });
  }
}
