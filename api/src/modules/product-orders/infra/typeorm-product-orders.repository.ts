import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityTarget, type ObjectLiteral } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import { SalespersonOrmEntity } from '@/modules/salespeople/infra/salesperson.orm-entity';
import { SalespersonSaleOrmEntity } from '@/modules/salespeople/infra/salesperson-sale.orm-entity';
import {
  ProductOrdersRepository,
  orderTotalCents,
  type LinkableNote,
  type ProductOrder,
  type ProductOrderCustomer,
  type ProductOrderFields,
  type ProductOrderItem,
  type ProductOrderQuery,
  type ProductOrderScope,
  type ProductOrderStatus,
} from '../domain/product-order';
import { ProductOrderOrmEntity } from './product-order.orm-entity';

interface OrderRow {
  id: string;
  tenant_id: string;
  environment: string;
  company_id: string;
  number: number;
  customer: ProductOrderCustomer;
  items: ProductOrderItem[];
  total_cents: string;
  notes: string | null;
  delivery_date: string | Date | null;
  status: string;
  nfe_document_id: string | null;
  invoiced_at: Date | null;
  salesperson_id: string | null;
  salesperson_name: string | null;
  payment_terms: string | null;
  external_ref: string | null;
  created_at: Date;
  updated_at: Date;
}

/** UPDATE ... RETURNING resolves to [rows, affected] in the pg driver. */
function rowsOf<T>(result: T[] | [T[], number]): T[] {
  return (Array.isArray(result[0]) ? result[0] : result) as T[];
}

const day = (value: string | Date | null): string | null => {
  if (value === null) return null;
  return typeof value === 'string'
    ? value.slice(0, 10)
    : value.toISOString().slice(0, 10);
};

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class TypeormProductOrdersRepository extends ProductOrdersRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(
    entity: EntityTarget<ObjectLiteral> = ProductOrderOrmEntity,
  ): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  /** The row and the name of who sold it. */
  private columns(): string {
    const salespeople = this.table(SalespersonOrmEntity);
    return `*, (SELECT p.name FROM ${salespeople} p WHERE p.id = salesperson_id) AS salesperson_name`;
  }

  companyBelongs(
    scope: ProductOrderScope,
    companyId: string,
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ id: string }>>(
        `SELECT id FROM ${this.table(CompanyOrmEntity)} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [companyId, scope.tenantId, scope.environment],
      );
      return rows.length > 0;
    });
  }

  byExternalRef(
    scope: ProductOrderScope,
    externalRef: string,
  ): Promise<ProductOrder | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<OrderRow[]>(
        `SELECT ${this.columns()} FROM ${this.table()} WHERE external_ref = $1 AND tenant_id = $2 AND environment = $3`,
        [externalRef, scope.tenantId, scope.environment],
      );
      return rows[0] ? this.toOrder(rows[0]) : null;
    });
  }

  /**
   * The number is the next one of the workspace; two orders at once retry on the unique index. A
   * reference already used gives back the order it created.
   */
  async create(
    scope: ProductOrderScope,
    fields: ProductOrderFields,
  ): Promise<ProductOrder> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await runWithTenant(scope.tenantId, async () => {
          const rows = await this.dataSource.query<OrderRow[]>(
            `INSERT INTO ${this.table()} (tenant_id, environment, company_id, number, customer, items, total_cents, notes, delivery_date, salesperson_id, payment_terms, external_ref)
             SELECT $1::uuid, $2::varchar, $3::uuid, COALESCE(MAX(number), 0) + 1, $4::jsonb, $5::jsonb, $6::bigint, $7::text, $8::date, $9::uuid, $10::varchar, $11::varchar
               FROM ${this.table()} WHERE tenant_id = $1::uuid AND environment = $2::varchar
             RETURNING ${this.columns()}`,
            [
              scope.tenantId,
              scope.environment,
              ...this.values(fields),
              fields.salespersonId ?? null,
              fields.paymentTerms ?? null,
              fields.externalRef ?? null,
            ],
          );
          return this.toOrder(rows[0]);
        });
      } catch (error) {
        const code = (error as { driverError?: { code?: string } }).driverError
          ?.code;
        if (code !== UNIQUE_VIOLATION) throw error;
        const same = fields.externalRef
          ? await this.byExternalRef(scope, fields.externalRef)
          : null;
        if (same) return same;
        if (attempt >= 4) throw error;
      }
    }
  }

  private values(fields: ProductOrderFields): unknown[] {
    return [
      fields.companyId,
      JSON.stringify(fields.customer),
      JSON.stringify(fields.items),
      orderTotalCents(fields.items),
      fields.notes,
      fields.deliveryDate,
    ];
  }

  byId(scope: ProductOrderScope, id: string): Promise<ProductOrder | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<OrderRow[]>(
        `SELECT ${this.columns()} FROM ${this.table()} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [id, scope.tenantId, scope.environment],
      );
      return rows[0] ? this.toOrder(rows[0]) : null;
    });
  }

  list(
    scope: ProductOrderScope,
    query: ProductOrderQuery,
  ): Promise<{ items: ProductOrder[]; total: number }> {
    return runWithTenant(scope.tenantId, async () => {
      const params: unknown[] = [
        scope.tenantId,
        scope.environment,
        query.status ?? null,
        query.companyId ?? null,
        query.salespersonId ?? null,
      ];
      const where = `tenant_id = $1 AND environment = $2 AND ($3::varchar IS NULL OR status = $3)
        AND ($4::uuid IS NULL OR company_id = $4)
        AND ($5::uuid IS NULL OR salesperson_id = $5)`;
      const [count] = await this.dataSource.query<Array<{ total: string }>>(
        `SELECT count(*) AS total FROM ${this.table()} WHERE ${where}`,
        params,
      );
      const rows = await this.dataSource.query<OrderRow[]>(
        `SELECT ${this.columns()} FROM ${this.table()} WHERE ${where} ORDER BY number DESC LIMIT $6 OFFSET $7`,
        [...params, query.limit, query.offset],
      );
      return {
        items: rows.map((row) => this.toOrder(row)),
        total: Number(count.total),
      };
    });
  }

  update(
    scope: ProductOrderScope,
    id: string,
    fields: ProductOrderFields,
    from: readonly ProductOrderStatus[],
  ): Promise<ProductOrder | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<OrderRow[]>(
          `UPDATE ${this.table()} SET company_id = $4, customer = $5::jsonb, items = $6::jsonb, total_cents = $7,
             notes = $8, delivery_date = $9::date,
             salesperson_id = CASE WHEN $11 THEN $12::uuid ELSE salesperson_id END,
             payment_terms = CASE WHEN $13 THEN $14::varchar ELSE payment_terms END, updated_at = now()
           WHERE id = $1 AND tenant_id = $2 AND environment = $3 AND status = ANY($10::varchar[])
           RETURNING ${this.columns()}`,
          [
            id,
            scope.tenantId,
            scope.environment,
            ...this.values(fields),
            [...from],
            fields.salespersonId !== undefined,
            fields.salespersonId ?? null,
            fields.paymentTerms !== undefined,
            fields.paymentTerms ?? null,
          ],
        ),
      );
      return rows[0] ? this.toOrder(rows[0]) : null;
    });
  }

  setStatus(
    scope: ProductOrderScope,
    id: string,
    status: Exclude<ProductOrderStatus, 'invoiced'>,
    from: readonly ProductOrderStatus[],
  ): Promise<ProductOrder | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<OrderRow[]>(
          `UPDATE ${this.table()} SET status = $4, updated_at = now()
           WHERE id = $1 AND tenant_id = $2 AND environment = $3 AND status = ANY($5::varchar[])
           RETURNING ${this.columns()}`,
          [id, scope.tenantId, scope.environment, status, [...from]],
        ),
      );
      return rows[0] ? this.toOrder(rows[0]) : null;
    });
  }

  markInvoiced(
    scope: ProductOrderScope,
    id: string,
    nfeDocumentId: string,
    at: Date,
  ): Promise<ProductOrder | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<OrderRow[]>(
          `UPDATE ${this.table()} SET status = 'invoiced', nfe_document_id = $4, invoiced_at = $5, updated_at = now()
           WHERE id = $1 AND tenant_id = $2 AND environment = $3 AND status <> 'invoiced'
           RETURNING ${this.columns()}`,
          [id, scope.tenantId, scope.environment, nfeDocumentId, at],
        ),
      );
      // The note counts for the commission of who sold the order; one already linked keeps its own.
      if (rows[0]?.salesperson_id)
        await this.dataSource.query(
          `INSERT INTO ${this.table(SalespersonSaleOrmEntity)} (nfe_document_id, tenant_id, salesperson_id)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [nfeDocumentId, scope.tenantId, rows[0].salesperson_id],
        );
      return rows[0] ? this.toOrder(rows[0]) : null;
    });
  }

  delete(
    scope: ProductOrderScope,
    id: string,
    from: readonly ProductOrderStatus[],
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<Array<{ id: string }>>(
          `DELETE FROM ${this.table()} WHERE id = $1 AND tenant_id = $2 AND environment = $3 AND status = ANY($4::varchar[]) RETURNING id`,
          [id, scope.tenantId, scope.environment, [...from]],
        ),
      );
      return rows.length > 0;
    });
  }

  note(
    scope: ProductOrderScope,
    nfeDocumentId: string,
  ): Promise<LinkableNote | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{ company_id: string; status: string }>
      >(
        `SELECT company_id, status FROM ${this.table(NfeDocumentOrmEntity)} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [nfeDocumentId, scope.tenantId, scope.environment],
      );
      return rows[0]
        ? { companyId: rows[0].company_id, status: rows[0].status }
        : null;
    });
  }

  private toOrder(row: OrderRow): ProductOrder {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      environment: row.environment as ExecutionEnvironment,
      companyId: row.company_id,
      number: row.number,
      customer: row.customer,
      items: row.items,
      totalCents: Number(row.total_cents),
      notes: row.notes,
      deliveryDate: day(row.delivery_date),
      status: row.status as ProductOrderStatus,
      nfeDocumentId: row.nfe_document_id,
      invoicedAt: row.invoiced_at,
      salespersonId: row.salesperson_id,
      salespersonName: row.salesperson_name,
      paymentTerms: row.payment_terms,
      externalRef: row.external_ref,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
