import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { CustomerOrmEntity } from '@/modules/invoice/infra/customer.orm-entity';
import { InvoiceReceivableOrmEntity } from '@/modules/receivables/infra/invoice-receivable.orm-entity';
import {
  StoreCreditRepository,
  availableCents,
  type StoreCreditAccount,
  type StoreCreditDebt,
  type StoreCreditScope,
} from '../domain/store-credit';

interface AccountRow {
  tax_id: string;
  name: string;
  credit_limit_cents: string | null;
  credit_days: number | null;
  open_cents: string;
  overdue_cents: string;
}

/** UPDATE ... RETURNING resolves to [rows, affected] in the pg driver. */
function rowsOf<T>(result: T[] | [T[], number]): T[] {
  return (Array.isArray(result[0]) ? result[0] : result) as T[];
}

function toAccount(row: AccountRow): StoreCreditAccount {
  const limit =
    row.credit_limit_cents === null ? null : Number(row.credit_limit_cents);
  const open = Number(row.open_cents);
  return {
    taxId: row.tax_id,
    name: row.name,
    limitCents: limit,
    days: row.credit_days,
    openCents: open,
    overdueCents: Number(row.overdue_cents),
    availableCents: availableCents(limit, open),
  };
}

@Injectable()
export class TypeormStoreCreditRepository extends StoreCreditRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private customers(): string {
    return this.dataSource.getMetadata(CustomerOrmEntity).tablePath;
  }

  private receivables(): string {
    return this.dataSource.getMetadata(InvoiceReceivableOrmEntity).tablePath;
  }

  /** The open fiado of each customer, summed in a lateral join. */
  private select(where: string): string {
    return `SELECT c.tax_id, c.name, c.credit_limit_cents, c.credit_days,
        COALESCE(d.open_cents, 0) AS open_cents, COALESCE(d.overdue_cents, 0) AS overdue_cents
      FROM ${this.customers()} c
      LEFT JOIN LATERAL (
        SELECT SUM(r.amount_cents) AS open_cents,
               SUM(r.amount_cents) FILTER (WHERE r.due_date < $3::date) AS overdue_cents
          FROM ${this.receivables()} r
         WHERE r.tenant_id = c.tenant_id AND r.environment = c.environment AND r.customer_tax_id = c.tax_id
           AND r.store_credit AND r.status = 'open'
      ) d ON true
      WHERE c.tenant_id = $1 AND c.environment = $2 AND ${where}`;
  }

  account(
    scope: StoreCreditScope,
    taxId: string,
    today: string,
  ): Promise<StoreCreditAccount | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<AccountRow[]>(
        this.select('c.tax_id = $4'),
        [scope.tenantId, scope.environment, today, taxId],
      );
      return rows[0] ? toAccount(rows[0]) : null;
    });
  }

  accounts(
    scope: StoreCreditScope,
    today: string,
  ): Promise<StoreCreditAccount[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<AccountRow[]>(
        `${this.select('(c.credit_limit_cents IS NOT NULL OR d.open_cents IS NOT NULL)')}
         ORDER BY COALESCE(d.open_cents, 0) DESC, lower(c.name) LIMIT 500`,
        [scope.tenantId, scope.environment, today],
      );
      return rows.map(toAccount);
    });
  }

  debts(scope: StoreCreditScope, taxId: string): Promise<StoreCreditDebt[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{
          id: string;
          document_type: 'nfe' | 'nfce';
          document_id: string;
          document_number: string | null;
          amount_cents: string;
          due_date: string | Date;
          created_at: Date;
        }>
      >(
        `SELECT id, document_type, document_id, document_number, amount_cents, due_date, created_at
           FROM ${this.receivables()}
          WHERE tenant_id = $1 AND environment = $2 AND customer_tax_id = $3 AND store_credit AND status = 'open'
          ORDER BY due_date, created_at LIMIT 200`,
        [scope.tenantId, scope.environment, taxId],
      );
      return rows.map((row) => ({
        receivableId: row.id,
        documentType: row.document_type,
        documentId: row.document_id,
        documentNumber: row.document_number,
        amountCents: Number(row.amount_cents),
        dueDate:
          typeof row.due_date === 'string'
            ? row.due_date.slice(0, 10)
            : row.due_date.toISOString().slice(0, 10),
        createdAt: row.created_at,
      }));
    });
  }

  setTerms(
    scope: StoreCreditScope,
    taxId: string,
    limitCents: number | null,
    days: number | null,
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<Array<{ id: string }>>(
          `UPDATE ${this.customers()} SET credit_limit_cents = $4, credit_days = $5, updated_at = now()
            WHERE tenant_id = $1 AND environment = $2 AND tax_id = $3 RETURNING id`,
          [scope.tenantId, scope.environment, taxId, limitCents, days],
        ),
      );
      return rows.length > 0;
    });
  }
}
