import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { PurchaseNoteOrmEntity } from '@/modules/purchase-notes/infra/purchase-note.orm-entity';
import {
  PayablesRepository,
  type NewPayable,
  type NoteWithXml,
  type Payable,
  type PayableQuery,
  type PayableScope,
  type PayableStatus,
} from '../domain/payable';
import { PayableOrmEntity } from './payable.orm-entity';

interface Row {
  id: string;
  company_id: string;
  purchase_note_id: string | null;
  installment: string | null;
  supplier_tax_id: string | null;
  supplier_name: string;
  description: string | null;
  due_date: string | Date;
  amount: string;
  status: string;
  paid_at: Date | null;
  created_at: Date;
}

const COLUMNS = `id, company_id, purchase_note_id, installment, supplier_tax_id, supplier_name, description,
  to_char(due_date, 'YYYY-MM-DD') AS due_date, amount::text AS amount, status, paid_at, created_at`;

function rowsOf<T>(result: T[] | [T[], number]): T[] {
  return result.length === 2 &&
    Array.isArray(result[0]) &&
    typeof result[1] === 'number'
    ? result[0]
    : (result as T[]);
}

function toPayable(row: Row): Payable {
  return {
    id: row.id,
    companyId: row.company_id,
    purchaseNoteId: row.purchase_note_id,
    installment: row.installment,
    supplierTaxId: row.supplier_tax_id,
    supplierName: row.supplier_name,
    description: row.description,
    dueDate:
      row.due_date instanceof Date
        ? row.due_date.toISOString().slice(0, 10)
        : row.due_date,
    amount: Number(row.amount).toFixed(2),
    status: row.status as PayableStatus,
    paidAt: row.paid_at,
    createdAt: row.created_at,
  };
}

@Injectable()
export class TypeormPayablesRepository extends PayablesRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(): string {
    return this.dataSource.getMetadata(PayableOrmEntity).tablePath;
  }

  private notes(): string {
    return this.dataSource.getMetadata(PurchaseNoteOrmEntity).tablePath;
  }

  list(scope: PayableScope, query: PayableQuery): Promise<Payable[]> {
    return runWithTenant(scope.tenantId, async () => {
      const params: unknown[] = [
        scope.tenantId,
        scope.environment,
        scope.companyId,
      ];
      const where = ['tenant_id = $1', 'environment = $2', 'company_id = $3'];
      if (query.status) {
        params.push(query.status);
        where.push(`status = $${params.length}`);
      }
      if (query.dueFrom) {
        params.push(query.dueFrom);
        where.push(`due_date >= $${params.length}::date`);
      }
      if (query.dueTo) {
        params.push(query.dueTo);
        where.push(`due_date <= $${params.length}::date`);
      }
      const rows = await this.dataSource.manager.query<Row[]>(
        `SELECT ${COLUMNS} FROM ${this.table()} WHERE ${where.join(' AND ')}
         ORDER BY due_date, supplier_name, installment NULLS FIRST LIMIT 500`,
        params,
      );
      return rows.map(toPayable);
    });
  }

  private insertSql(onConflict: string): string {
    return `INSERT INTO ${this.table()} (tenant_id, environment, company_id, purchase_note_id, installment,
              supplier_tax_id, supplier_name, description, due_date, amount)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10)
            ${onConflict}
            RETURNING ${COLUMNS}`;
  }

  private values(scope: PayableScope, input: NewPayable): unknown[] {
    return [
      scope.tenantId,
      scope.environment,
      scope.companyId,
      input.purchaseNoteId ?? null,
      input.installment ?? null,
      input.supplierTaxId ?? null,
      input.supplierName,
      input.description ?? null,
      input.dueDate,
      input.amount,
    ];
  }

  create(scope: PayableScope, input: NewPayable): Promise<Payable> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<Row[]>(
        this.insertSql(''),
        this.values(scope, input),
      );
      return toPayable(rows[0]);
    });
  }

  createMissing(scope: PayableScope, inputs: NewPayable[]): Promise<number> {
    return runWithTenant(scope.tenantId, async () => {
      let created = 0;
      for (const input of inputs) {
        const rows = await this.dataSource.manager.query<Row[]>(
          this.insertSql(
            'ON CONFLICT (purchase_note_id, installment) WHERE purchase_note_id IS NOT NULL DO NOTHING',
          ),
          this.values(scope, input),
        );
        created += rows.length;
      }
      return created;
    });
  }

  setStatus(
    scope: PayableScope,
    id: string,
    status: PayableStatus,
    paidAt: Date | null,
  ): Promise<Payable | null> {
    return runWithTenant(scope.tenantId, async () => {
      const result = await this.dataSource.manager.query<
        Row[] | [Row[], number]
      >(
        `UPDATE ${this.table()} SET status = $5, paid_at = $6, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND environment = $3 AND company_id = $4
         RETURNING ${COLUMNS}`,
        [
          id,
          scope.tenantId,
          scope.environment,
          scope.companyId,
          status,
          paidAt,
        ],
      );
      const rows = rowsOf(result);
      return rows[0] ? toPayable(rows[0]) : null;
    });
  }

  notesWithXml(scope: PayableScope, limit: number): Promise<NoteWithXml[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<
        Array<{
          id: string;
          issuer_tax_id: string;
          issuer_name: string;
          access_key: string;
          full_xml: string;
        }>
      >(
        `SELECT id, issuer_tax_id, issuer_name, access_key, full_xml FROM ${this.notes()}
         WHERE tenant_id = $1 AND environment = $2 AND company_id = $3 AND full_xml IS NOT NULL
           AND status <> 'cancelled'
         ORDER BY issued_at DESC NULLS LAST LIMIT $4`,
        [scope.tenantId, scope.environment, scope.companyId, limit],
      );
      return rows.map((row) => ({
        id: row.id,
        issuerTaxId: row.issuer_tax_id,
        issuerName: row.issuer_name,
        accessKey: row.access_key,
        fullXml: row.full_xml,
      }));
    });
  }
}
