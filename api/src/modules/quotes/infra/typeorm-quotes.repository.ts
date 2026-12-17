import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityTarget, type ObjectLiteral } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { InvoiceOrmEntity } from '@/modules/invoice/infra/invoice.orm-entity';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  QuotesRepository,
  type LinkableInvoice,
  type Quote,
  type QuoteCustomer,
  type QuoteFields,
  type QuoteQuery,
  type QuoteScope,
  type QuoteStatus,
} from '../domain/quote';
import { QuoteOrmEntity } from './quote.orm-entity';

interface QuoteRow {
  id: string;
  tenant_id: string;
  environment: string;
  company_id: string;
  number: number;
  customer: QuoteCustomer;
  description: string;
  service_code: string;
  municipality_code: string | null;
  amount_cents: string;
  notes: string | null;
  valid_until: string | Date | null;
  status: string;
  invoice_id: string | null;
  invoiced_at: Date | null;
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
export class TypeormQuotesRepository extends QuotesRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(entity: EntityTarget<ObjectLiteral> = QuoteOrmEntity): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  companyBelongs(scope: QuoteScope, companyId: string): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ id: string }>>(
        `SELECT id FROM ${this.table(CompanyOrmEntity)} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [companyId, scope.tenantId, scope.environment],
      );
      return rows.length > 0;
    });
  }

  /** The number is the next one of the workspace; two quotes at once retry on the unique index. */
  async create(scope: QuoteScope, fields: QuoteFields): Promise<Quote> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await runWithTenant(scope.tenantId, async () => {
          const rows = await this.dataSource.query<QuoteRow[]>(
            `INSERT INTO ${this.table()} (tenant_id, environment, company_id, number, customer, description,
               service_code, municipality_code, amount_cents, notes, valid_until)
             SELECT $1::uuid, $2::varchar, $3::uuid, COALESCE(MAX(number), 0) + 1, $4::jsonb, $5::text, $6::varchar,
               $7::varchar, $8::bigint, $9::text, $10::date
               FROM ${this.table()} WHERE tenant_id = $1::uuid AND environment = $2::varchar
             RETURNING *`,
            [scope.tenantId, scope.environment, ...this.values(fields)],
          );
          return this.toQuote(rows[0]);
        });
      } catch (error) {
        const code = (error as { driverError?: { code?: string } }).driverError
          ?.code;
        if (code !== UNIQUE_VIOLATION || attempt >= 4) throw error;
      }
    }
  }

  private values(fields: QuoteFields): unknown[] {
    return [
      fields.companyId,
      JSON.stringify(fields.customer),
      fields.service.description,
      fields.service.code,
      fields.service.municipalityCode,
      fields.amountCents,
      fields.notes,
      fields.validUntil,
    ];
  }

  byId(scope: QuoteScope, id: string): Promise<Quote | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<QuoteRow[]>(
        `SELECT * FROM ${this.table()} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [id, scope.tenantId, scope.environment],
      );
      return rows[0] ? this.toQuote(rows[0]) : null;
    });
  }

  list(
    scope: QuoteScope,
    query: QuoteQuery,
  ): Promise<{ items: Quote[]; total: number }> {
    return runWithTenant(scope.tenantId, async () => {
      const params: unknown[] = [
        scope.tenantId,
        scope.environment,
        query.status ?? null,
        query.companyId ?? null,
      ];
      const where = `tenant_id = $1 AND environment = $2 AND ($3::varchar IS NULL OR status = $3)
        AND ($4::uuid IS NULL OR company_id = $4)`;
      const [count] = await this.dataSource.query<Array<{ total: string }>>(
        `SELECT count(*) AS total FROM ${this.table()} WHERE ${where}`,
        params,
      );
      const rows = await this.dataSource.query<QuoteRow[]>(
        `SELECT * FROM ${this.table()} WHERE ${where} ORDER BY number DESC LIMIT $5 OFFSET $6`,
        [...params, query.limit, query.offset],
      );
      return {
        items: rows.map((row) => this.toQuote(row)),
        total: Number(count.total),
      };
    });
  }

  update(
    scope: QuoteScope,
    id: string,
    fields: QuoteFields,
    from: readonly QuoteStatus[],
  ): Promise<Quote | null> {
    return this.change(
      scope,
      id,
      `company_id = $4, customer = $5, description = $6, service_code = $7, municipality_code = $8,
       amount_cents = $9, notes = $10, valid_until = $11`,
      this.values(fields),
      from,
    );
  }

  setStatus(
    scope: QuoteScope,
    id: string,
    status: Exclude<QuoteStatus, 'invoiced'>,
    from: readonly QuoteStatus[],
  ): Promise<Quote | null> {
    return this.change(scope, id, 'status = $4', [status], from);
  }

  markInvoiced(
    scope: QuoteScope,
    id: string,
    invoiceId: string,
    at: Date,
  ): Promise<Quote | null> {
    return this.change(
      scope,
      id,
      `status = 'invoiced', invoice_id = $4, invoiced_at = $5`,
      [invoiceId, at],
      ['open', 'accepted', 'declined'],
    );
  }

  /** `set` uses $4 onwards; the status guard is the last parameter. */
  private change(
    scope: QuoteScope,
    id: string,
    set: string,
    values: unknown[],
    from: readonly QuoteStatus[],
  ): Promise<Quote | null> {
    return runWithTenant(scope.tenantId, async () => {
      const guard = `$${values.length + 4}`;
      const rows = rowsOf(
        await this.dataSource.query<QuoteRow[]>(
          `UPDATE ${this.table()} SET ${set}, updated_at = now()
           WHERE id = $1 AND tenant_id = $2 AND environment = $3 AND status = ANY(${guard})
           RETURNING *`,
          [id, scope.tenantId, scope.environment, ...values, [...from]],
        ),
      );
      return rows[0] ? this.toQuote(rows[0]) : null;
    });
  }

  delete(
    scope: QuoteScope,
    id: string,
    from: readonly QuoteStatus[],
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<Array<{ id: string }>>(
          `DELETE FROM ${this.table()} WHERE id = $1 AND tenant_id = $2 AND environment = $3 AND status = ANY($4) RETURNING id`,
          [id, scope.tenantId, scope.environment, [...from]],
        ),
      );
      return rows.length > 0;
    });
  }

  invoice(
    scope: QuoteScope,
    invoiceId: string,
  ): Promise<LinkableInvoice | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{ company_id: string; status: string }>
      >(
        `SELECT company_id, status FROM ${this.table(InvoiceOrmEntity)} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [invoiceId, scope.tenantId, scope.environment],
      );
      return rows[0]
        ? { companyId: rows[0].company_id, status: rows[0].status }
        : null;
    });
  }

  private toQuote(row: QuoteRow): Quote {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      environment: row.environment as ExecutionEnvironment,
      companyId: row.company_id,
      number: Number(row.number),
      customer: row.customer,
      service: {
        description: row.description,
        code: row.service_code,
        municipalityCode: row.municipality_code,
      },
      amountCents: Number(row.amount_cents),
      notes: row.notes,
      validUntil: day(row.valid_until),
      status: row.status as QuoteStatus,
      invoiceId: row.invoice_id,
      invoicedAt: row.invoiced_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
