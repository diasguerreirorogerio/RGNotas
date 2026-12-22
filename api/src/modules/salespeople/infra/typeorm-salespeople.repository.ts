import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import {
  SalespeopleRepository,
  type Salesperson,
  type SalespersonInput,
  type SalespersonSales,
  type SalespersonScope,
} from '../domain/salesperson';
import { SalespersonSaleOrmEntity } from './salesperson-sale.orm-entity';
import { SalespersonOrmEntity } from './salesperson.orm-entity';

interface Row {
  id: string;
  company_id: string;
  name: string;
  commission_percent: string;
  active: boolean;
  created_at: Date;
}

const COLUMNS = `id, company_id, name, commission_percent::text AS commission_percent, active, created_at`;

function toSalesperson(row: Row): Salesperson {
  return {
    id: row.id,
    companyId: row.company_id,
    name: row.name,
    commissionPercent: Number(row.commission_percent).toFixed(2),
    active: row.active,
    createdAt: row.created_at,
  };
}

/** `UPDATE ... RETURNING` comes back as `[rows, count]` from the pg driver. */
function rowsOf<T>(result: T[] | [T[], number]): T[] {
  return result.length === 2 &&
    Array.isArray(result[0]) &&
    typeof result[1] === 'number'
    ? result[0]
    : (result as T[]);
}

/** Notes that count as sold: authorized, or issued offline and still waiting for the SEFAZ. */
const SOLD = `('authorized', 'contingency_pending')`;

@Injectable()
export class TypeormSalespeopleRepository extends SalespeopleRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(
    entity:
      | typeof SalespersonOrmEntity
      | typeof SalespersonSaleOrmEntity
      | typeof NfeDocumentOrmEntity = SalespersonOrmEntity,
  ): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  list(scope: SalespersonScope): Promise<Salesperson[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<Row[]>(
        `SELECT ${COLUMNS} FROM ${this.table()}
          WHERE tenant_id = $1 AND environment = $2 AND company_id = $3
          ORDER BY active DESC, name LIMIT 500`,
        [scope.tenantId, scope.environment, scope.companyId],
      );
      return rows.map(toSalesperson);
    });
  }

  create(
    scope: SalespersonScope,
    input: SalespersonInput,
  ): Promise<Salesperson> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<Row[]>(
        `INSERT INTO ${this.table()} (tenant_id, environment, company_id, name, commission_percent, active)
         VALUES ($1, $2, $3, $4, $5::numeric, $6)
         RETURNING ${COLUMNS}`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          input.name,
          input.commissionPercent,
          input.active ?? true,
        ],
      );
      return toSalesperson(rows[0]);
    });
  }

  update(
    scope: SalespersonScope,
    id: string,
    input: SalespersonInput,
  ): Promise<Salesperson | null> {
    return runWithTenant(scope.tenantId, async () => {
      const result = await this.dataSource.manager.query<
        Row[] | [Row[], number]
      >(
        `UPDATE ${this.table()}
            SET name = $5, commission_percent = $6::numeric, active = COALESCE($7, active), updated_at = now()
          WHERE tenant_id = $1 AND environment = $2 AND company_id = $3 AND id = $4
          RETURNING ${COLUMNS}`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          id,
          input.name,
          input.commissionPercent,
          input.active ?? null,
        ],
      );
      const row = rowsOf(result)[0];
      return row ? toSalesperson(row) : null;
    });
  }

  link(
    scope: SalespersonScope,
    salespersonId: string,
    nfeDocumentId: string,
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<Array<{ ok: boolean }>>(
        `WITH target AS (
           SELECT p.id AS salesperson_id, d.id AS document_id
             FROM ${this.table()} p
             JOIN ${this.table(NfeDocumentOrmEntity)} d
               ON d.tenant_id = p.tenant_id AND d.company_id = p.company_id
              AND d.environment = p.environment
            WHERE p.tenant_id = $1 AND p.environment = $2 AND p.company_id = $3
              AND p.id = $4 AND p.active AND d.id = $5
         ), inserted AS (
           INSERT INTO ${this.table(SalespersonSaleOrmEntity)} (nfe_document_id, tenant_id, salesperson_id)
           SELECT document_id, $1, salesperson_id FROM target
           ON CONFLICT DO NOTHING
           RETURNING 1
         )
         SELECT EXISTS (SELECT 1 FROM target) AS ok`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          salespersonId,
          nfeDocumentId,
        ],
      );
      return rows[0]?.ok === true;
    });
  }

  sales(
    scope: SalespersonScope,
    from: Date,
    to: Date,
  ): Promise<SalespersonSales[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<
        Array<{ salesperson_id: string; notes: string; total: string }>
      >(
        `SELECT s.salesperson_id, count(*)::text AS notes,
                COALESCE(SUM((d.totals->>'vNF')::numeric), 0)::text AS total
           FROM ${this.table(SalespersonSaleOrmEntity)} s
           JOIN ${this.table()} p ON p.id = s.salesperson_id AND p.tenant_id = s.tenant_id
           JOIN ${this.table(NfeDocumentOrmEntity)} d ON d.id = s.nfe_document_id AND d.tenant_id = s.tenant_id
          WHERE s.tenant_id = $1 AND p.environment = $2 AND p.company_id = $3
            AND d.status IN ${SOLD}
            AND COALESCE(d.authorized_at, d.issued_at, d.created_at) >= $4
            AND COALESCE(d.authorized_at, d.issued_at, d.created_at) < $5
          GROUP BY s.salesperson_id`,
        [scope.tenantId, scope.environment, scope.companyId, from, to],
      );
      return rows.map((row) => ({
        salespersonId: row.salesperson_id,
        notes: Number(row.notes),
        total: Number(row.total).toFixed(2),
      }));
    });
  }
}
