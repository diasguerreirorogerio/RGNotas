import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityTarget, type ObjectLiteral } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import type { CashDayNote } from '@/modules/nfe/domain/nfce-cash-day';
import type { NfePaymentSnapshot } from '@/modules/nfe/domain/nfe-document';
import type { NfeStatus } from '@/modules/nfe/domain/nfe-status';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import {
  CashSessionAlreadyOpenError,
  CashSessionsRepository,
  type CashMovement,
  type CashMovementKind,
  type CashSession,
  type CashSessionScope,
  type CloseCashSession,
  type NewCashMovement,
  type OpenCashSession,
} from '../domain/cash-session';
import { CashSessionMovementOrmEntity } from './cash-session-movement.orm-entity';
import { CashSessionNoteOrmEntity } from './cash-session-note.orm-entity';
import { CashSessionOrmEntity } from './cash-session.orm-entity';

interface SessionRow {
  id: string;
  company_id: string;
  operator_id: string;
  operator_name: string;
  opened_at: Date;
  opening_float: string;
  closed_at: Date | null;
  closed_by_name: string | null;
  counted_cash: string | null;
  expected_cash: string | null;
  note: string | null;
}

interface MovementRow {
  id: string;
  kind: string;
  amount: string;
  note: string | null;
  user_name: string;
  created_at: Date;
}

/** UPDATE ... RETURNING resolves to [rows, affected] in the pg driver. */
function rowsOf<T>(result: T[] | [T[], number]): T[] {
  return (Array.isArray(result[0]) ? result[0] : result) as T[];
}

const UNIQUE_VIOLATION = '23505';
const SESSION_COLUMNS = `id, company_id, operator_id, operator_name, opened_at, opening_float, closed_at,
  closed_by_name, counted_cash, expected_cash, note`;

const toSession = (row: SessionRow): CashSession => ({
  id: row.id,
  companyId: row.company_id,
  operatorId: row.operator_id,
  operatorName: row.operator_name,
  openedAt: row.opened_at.toISOString(),
  openingFloat: row.opening_float,
  closedAt: row.closed_at?.toISOString() ?? null,
  closedByName: row.closed_by_name,
  countedCash: row.counted_cash,
  expectedCash: row.expected_cash,
  note: row.note,
});

const toMovement = (row: MovementRow): CashMovement => ({
  id: row.id,
  kind: row.kind as CashMovementKind,
  amount: row.amount,
  note: row.note,
  userName: row.user_name,
  createdAt: row.created_at.toISOString(),
});

@Injectable()
export class TypeormCashSessionsRepository extends CashSessionsRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(
    entity: EntityTarget<ObjectLiteral> = CashSessionOrmEntity,
  ): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  companyBelongs(scope: CashSessionScope, companyId: string): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ id: string }>>(
        `SELECT id FROM ${this.table(CompanyOrmEntity)} WHERE id = $1 AND tenant_id = $2 AND environment = $3`,
        [companyId, scope.tenantId, scope.environment],
      );
      return rows.length > 0;
    });
  }

  async open(
    scope: CashSessionScope,
    input: OpenCashSession,
  ): Promise<CashSession> {
    try {
      return await runWithTenant(scope.tenantId, async () => {
        const rows = await this.dataSource.query<SessionRow[]>(
          `INSERT INTO ${this.table()} (tenant_id, environment, company_id, operator_id, operator_name, opening_float)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${SESSION_COLUMNS}`,
          [
            scope.tenantId,
            scope.environment,
            input.companyId,
            input.operatorId,
            input.operatorName,
            input.openingFloat,
          ],
        );
        return toSession(rows[0]);
      });
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION)
        throw new CashSessionAlreadyOpenError();
      throw error;
    }
  }

  current(
    scope: CashSessionScope,
    companyId: string,
    operatorId: string,
  ): Promise<CashSession | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<SessionRow[]>(
        `SELECT ${SESSION_COLUMNS} FROM ${this.table()}
          WHERE tenant_id = $1 AND environment = $2 AND company_id = $3 AND operator_id = $4 AND closed_at IS NULL`,
        [scope.tenantId, scope.environment, companyId, operatorId],
      );
      return rows[0] ? toSession(rows[0]) : null;
    });
  }

  find(
    scope: CashSessionScope,
    companyId: string,
    id: string,
  ): Promise<CashSession | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<SessionRow[]>(
        `SELECT ${SESSION_COLUMNS} FROM ${this.table()}
          WHERE tenant_id = $1 AND environment = $2 AND company_id = $3 AND id = $4`,
        [scope.tenantId, scope.environment, companyId, id],
      );
      return rows[0] ? toSession(rows[0]) : null;
    });
  }

  list(
    scope: CashSessionScope,
    companyId: string,
    limit: number,
  ): Promise<CashSession[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<SessionRow[]>(
        `SELECT ${SESSION_COLUMNS} FROM ${this.table()}
          WHERE tenant_id = $1 AND environment = $2 AND company_id = $3
          ORDER BY (closed_at IS NULL) DESC, opened_at DESC
          LIMIT $4`,
        [scope.tenantId, scope.environment, companyId, limit],
      );
      return rows.map(toSession);
    });
  }

  movements(
    scope: CashSessionScope,
    sessionId: string,
  ): Promise<CashMovement[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<MovementRow[]>(
        `SELECT id, kind, amount, note, user_name, created_at FROM ${this.table(CashSessionMovementOrmEntity)}
          WHERE tenant_id = $1 AND session_id = $2 ORDER BY created_at, id`,
        [scope.tenantId, sessionId],
      );
      return rows.map(toMovement);
    });
  }

  addMovement(
    scope: CashSessionScope,
    sessionId: string,
    movement: NewCashMovement,
  ): Promise<CashMovement | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<MovementRow[]>(
        `INSERT INTO ${this.table(CashSessionMovementOrmEntity)} (tenant_id, session_id, kind, amount, note, user_name)
         SELECT $1, s.id, $3, $4, $5, $6 FROM ${this.table()} s
          WHERE s.tenant_id = $1 AND s.id = $2 AND s.closed_at IS NULL
         RETURNING id, kind, amount, note, user_name, created_at`,
        [
          scope.tenantId,
          sessionId,
          movement.kind,
          movement.amount,
          movement.note,
          movement.userName,
        ],
      );
      return rows[0] ? toMovement(rows[0]) : null;
    });
  }

  attachNote(
    scope: CashSessionScope,
    session: CashSession,
    nfeDocumentId: string,
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ ok: boolean }>>(
        `WITH target AS (
           SELECT s.id AS session_id, d.id AS document_id
             FROM ${this.table()} s
             JOIN ${this.table(NfeDocumentOrmEntity)} d
               ON d.tenant_id = s.tenant_id AND d.company_id = s.company_id
              AND d.environment = s.environment AND d.model = 65
            WHERE s.tenant_id = $1 AND s.id = $2 AND s.closed_at IS NULL AND d.id = $3
         ), inserted AS (
           INSERT INTO ${this.table(CashSessionNoteOrmEntity)} (session_id, tenant_id, nfe_document_id)
           SELECT session_id, $1, document_id FROM target
           ON CONFLICT DO NOTHING
           RETURNING 1
         )
         SELECT EXISTS (SELECT 1 FROM target) AS ok`,
        [scope.tenantId, session.id, nfeDocumentId],
      );
      return rows[0]?.ok === true;
    });
  }

  notes(scope: CashSessionScope, sessionId: string): Promise<CashDayNote[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{
          status: string;
          number: number | null;
          totals: { vNF?: string } | null;
          payment: NfePaymentSnapshot | null;
        }>
      >(
        `SELECT d.status, d.number, d.totals, d.payment
           FROM ${this.table(CashSessionNoteOrmEntity)} n
           JOIN ${this.table(NfeDocumentOrmEntity)} d ON d.id = n.nfe_document_id AND d.tenant_id = n.tenant_id
          WHERE n.tenant_id = $1 AND n.session_id = $2`,
        [scope.tenantId, sessionId],
      );
      return rows.map((row) => ({
        status: row.status as NfeStatus,
        number: row.number,
        total: String(row.totals?.vNF ?? '0.00'),
        payment: row.payment ?? null,
      }));
    });
  }

  close(
    scope: CashSessionScope,
    sessionId: string,
    input: CloseCashSession,
  ): Promise<CashSession | null> {
    return runWithTenant(scope.tenantId, async () => {
      const result = await this.dataSource.query<
        SessionRow[] | [SessionRow[], number]
      >(
        `UPDATE ${this.table()}
            SET closed_at = now(), counted_cash = $3, expected_cash = $4, closed_by_name = $5, note = $6
          WHERE tenant_id = $1 AND id = $2 AND closed_at IS NULL
          RETURNING ${SESSION_COLUMNS}`,
        [
          scope.tenantId,
          sessionId,
          input.countedCash,
          input.expectedCash,
          input.closedByName,
          input.note,
        ],
      );
      const rows = rowsOf(result);
      return rows[0] ? toSession(rows[0]) : null;
    });
  }
}
