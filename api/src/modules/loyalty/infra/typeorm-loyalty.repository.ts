import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import {
  LoyaltyRepository,
  VOID_NOTE_STATUSES,
  type LoyaltyCustomer,
  type LoyaltyEntryKind,
  type LoyaltyNote,
  type LoyaltyProgram,
  type LoyaltyScope,
  type AdjustResult,
  type LoyaltySummary,
  type RedeemResult,
} from '../domain/loyalty';
import { LoyaltyEntryOrmEntity } from './loyalty-entry.orm-entity';
import { LoyaltyProgramOrmEntity } from './loyalty-program.orm-entity';

const VOID = `(${VOID_NOTE_STATUSES.map((s) => `'${s}'`).join(', ')})`;
const ENTRIES_SHOWN = 50;

const cents = (value: string | null | undefined): number =>
  Math.round(Number(value ?? 0) * 100);

@Injectable()
export class TypeormLoyaltyRepository extends LoyaltyRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(
    entity:
      | typeof LoyaltyProgramOrmEntity
      | typeof LoyaltyEntryOrmEntity
      | typeof NfeDocumentOrmEntity,
  ): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  program(scope: LoyaltyScope): Promise<LoyaltyProgram> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<
        Array<{ active: boolean; cashback_percent: string; updated_at: Date }>
      >(
        `SELECT active, cashback_percent::text AS cashback_percent, updated_at
           FROM ${this.table(LoyaltyProgramOrmEntity)}
          WHERE tenant_id = $1 AND environment = $2 AND company_id = $3`,
        [scope.tenantId, scope.environment, scope.companyId],
      );
      const row = rows[0];
      return {
        companyId: scope.companyId,
        active: row?.active ?? false,
        cashbackPercent: Number(row?.cashback_percent ?? 0).toFixed(2),
        updatedAt: row?.updated_at ?? null,
      };
    });
  }

  saveProgram(
    scope: LoyaltyScope,
    input: { active: boolean; cashbackPercent: string },
  ): Promise<LoyaltyProgram> {
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.manager.query(
        `INSERT INTO ${this.table(LoyaltyProgramOrmEntity)} (company_id, tenant_id, environment, active, cashback_percent)
         VALUES ($3, $1, $2, $4, $5::numeric)
         ON CONFLICT (company_id) DO UPDATE
           SET active = EXCLUDED.active, cashback_percent = EXCLUDED.cashback_percent, updated_at = now()
         WHERE ${this.table(LoyaltyProgramOrmEntity)}.tenant_id = EXCLUDED.tenant_id`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          input.active,
          input.cashbackPercent,
        ],
      );
      return this.program(scope);
    });
  }

  private async balance(
    manager: EntityManager,
    scope: LoyaltyScope,
    taxId: string,
  ): Promise<number> {
    const rows = await manager.query<Array<{ total: string }>>(
      `SELECT COALESCE(SUM(e.amount_cents), 0)::text AS total
         FROM ${this.table(LoyaltyEntryOrmEntity)} e
         LEFT JOIN ${this.table(NfeDocumentOrmEntity)} d ON d.id = e.nfe_document_id AND d.tenant_id = e.tenant_id
        WHERE e.tenant_id = $1 AND e.environment = $2 AND e.company_id = $3 AND e.tax_id = $4
          AND (e.nfe_document_id IS NULL OR d.status NOT IN ${VOID})`,
      [scope.tenantId, scope.environment, scope.companyId, taxId],
    );
    return Number(rows[0]?.total ?? 0);
  }

  customer(scope: LoyaltyScope, taxId: string): Promise<LoyaltyCustomer> {
    return runWithTenant(scope.tenantId, async () => {
      const manager = this.dataSource.manager;
      const balanceCents = await this.balance(manager, scope, taxId);
      const rows = await manager.query<
        Array<{
          id: string;
          kind: LoyaltyEntryKind;
          amount_cents: string;
          nfe_document_id: string | null;
          number: number | null;
          series: number | null;
          status: string | null;
          description: string | null;
          created_at: Date;
        }>
      >(
        `SELECT e.id, e.kind, e.amount_cents::text AS amount_cents, e.nfe_document_id,
                d.number, d.series, d.status, e.description, e.created_at
           FROM ${this.table(LoyaltyEntryOrmEntity)} e
           LEFT JOIN ${this.table(NfeDocumentOrmEntity)} d ON d.id = e.nfe_document_id AND d.tenant_id = e.tenant_id
          WHERE e.tenant_id = $1 AND e.environment = $2 AND e.company_id = $3 AND e.tax_id = $4
          ORDER BY e.created_at DESC, e.id DESC
          LIMIT ${ENTRIES_SHOWN}`,
        [scope.tenantId, scope.environment, scope.companyId, taxId],
      );
      return {
        taxId,
        balanceCents,
        entries: rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          amountCents: Number(row.amount_cents),
          nfeDocumentId: row.nfe_document_id,
          note:
            row.nfe_document_id && row.status
              ? { number: row.number, series: row.series, status: row.status }
              : null,
          counts:
            !row.status ||
            !(VOID_NOTE_STATUSES as readonly string[]).includes(row.status),
          description: row.description,
          createdAt: row.created_at,
        })),
      };
    });
  }

  note(
    scope: LoyaltyScope,
    nfeDocumentId: string,
  ): Promise<LoyaltyNote | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.manager.query<
        Array<{
          id: string;
          tax_id: string | null;
          v_nf: string | null;
          v_desc: string | null;
          status: string;
        }>
      >(
        `SELECT id, recipient->>'taxId' AS tax_id, totals->>'vNF' AS v_nf, totals->>'vDesc' AS v_desc, status
           FROM ${this.table(NfeDocumentOrmEntity)}
          WHERE tenant_id = $1 AND environment = $2 AND company_id = $3 AND id = $4`,
        [scope.tenantId, scope.environment, scope.companyId, nfeDocumentId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        taxId: row.tax_id ? row.tax_id.toUpperCase() : null,
        totalCents: cents(row.v_nf),
        discountCents: cents(row.v_desc),
        status: row.status,
      };
    });
  }

  earn(
    scope: LoyaltyScope,
    note: LoyaltyNote,
    amountCents: number,
  ): Promise<number> {
    return runWithTenant(scope.tenantId, async () => {
      if (!note.taxId || amountCents <= 0) return 0;
      const rows = await this.dataSource.manager.query<Array<{ id: string }>>(
        `INSERT INTO ${this.table(LoyaltyEntryOrmEntity)}
           (tenant_id, environment, company_id, tax_id, kind, amount_cents, nfe_document_id)
         VALUES ($1, $2, $3, $4, 'earn', $5, $6)
         ON CONFLICT (nfe_document_id, kind) WHERE nfe_document_id IS NOT NULL DO NOTHING
         RETURNING id`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          note.taxId,
          amountCents,
          note.id,
        ],
      );
      return rows.length > 0 ? amountCents : 0;
    });
  }

  redeem(
    scope: LoyaltyScope,
    note: LoyaltyNote & { taxId: string },
    amountCents: number,
  ): Promise<RedeemResult> {
    return runWithTenant(scope.tenantId, () =>
      this.dataSource.transaction(async (manager) => {
        await manager.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [`loyalty:${scope.tenantId}:${scope.companyId}:${note.taxId}`],
        );
        const already = await manager.query<Array<{ id: string }>>(
          `SELECT id FROM ${this.table(LoyaltyEntryOrmEntity)}
            WHERE tenant_id = $1 AND nfe_document_id = $2 AND kind = 'redeem'`,
          [scope.tenantId, note.id],
        );
        const balanceCents = await this.balance(manager, scope, note.taxId);
        if (already.length > 0) return { ok: true, balanceCents };
        if (amountCents > balanceCents)
          return { ok: false, reason: 'insufficient' };
        await manager.query(
          `INSERT INTO ${this.table(LoyaltyEntryOrmEntity)}
             (tenant_id, environment, company_id, tax_id, kind, amount_cents, nfe_document_id)
           VALUES ($1, $2, $3, $4, 'redeem', $5, $6)`,
          [
            scope.tenantId,
            scope.environment,
            scope.companyId,
            note.taxId,
            -amountCents,
            note.id,
          ],
        );
        return { ok: true, balanceCents: balanceCents - amountCents };
      }),
    );
  }

  adjust(
    scope: LoyaltyScope,
    taxId: string,
    amountCents: number,
    description: string,
  ): Promise<AdjustResult> {
    return runWithTenant(scope.tenantId, () =>
      this.dataSource.transaction(async (manager) => {
        await manager.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [`loyalty:${scope.tenantId}:${scope.companyId}:${taxId}`],
        );
        const balanceCents = await this.balance(manager, scope, taxId);
        if (balanceCents + amountCents < 0)
          return { ok: false, reason: 'insufficient' };
        await manager.query(
          `INSERT INTO ${this.table(LoyaltyEntryOrmEntity)}
             (tenant_id, environment, company_id, tax_id, kind, amount_cents, description)
           VALUES ($1, $2, $3, $4, 'adjust', $5, $6)`,
          [
            scope.tenantId,
            scope.environment,
            scope.companyId,
            taxId,
            amountCents,
            description,
          ],
        );
        return { ok: true, balanceCents: balanceCents + amountCents };
      }),
    );
  }

  summary(
    scope: LoyaltyScope,
    period: { from: string; to: string },
  ): Promise<LoyaltySummary> {
    return runWithTenant(scope.tenantId, async () => {
      const entries = this.table(LoyaltyEntryOrmEntity);
      const notes = this.table(NfeDocumentOrmEntity);
      const counting = `FROM ${entries} e
          LEFT JOIN ${notes} d ON d.id = e.nfe_document_id AND d.tenant_id = e.tenant_id
         WHERE e.tenant_id = $1 AND e.environment = $2 AND e.company_id = $3
           AND (e.nfe_document_id IS NULL OR d.status NOT IN ${VOID})`;
      const [open] = await this.dataSource.manager.query<
        Array<{ total: string; customers: string }>
      >(
        `SELECT COALESCE(SUM(balance), 0)::text AS total, COUNT(*) FILTER (WHERE balance > 0)::text AS customers
           FROM (SELECT e.tax_id, SUM(e.amount_cents) AS balance ${counting} GROUP BY e.tax_id) b`,
        [scope.tenantId, scope.environment, scope.companyId],
      );
      const [moved] = await this.dataSource.manager.query<
        Array<{ earned: string; redeemed: string; adjusted: string }>
      >(
        `SELECT COALESCE(SUM(e.amount_cents) FILTER (WHERE e.kind = 'earn'), 0)::text AS earned,
                COALESCE(-SUM(e.amount_cents) FILTER (WHERE e.kind = 'redeem'), 0)::text AS redeemed,
                COALESCE(SUM(e.amount_cents) FILTER (WHERE e.kind = 'adjust'), 0)::text AS adjusted
           ${counting}
           AND e.created_at >= ($4::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'
           AND e.created_at < ($5::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          period.from,
          period.to,
        ],
      );
      return {
        openBalanceCents: Number(open?.total ?? 0),
        customersWithBalance: Number(open?.customers ?? 0),
        period,
        earnedCents: Number(moved?.earned ?? 0),
        redeemedCents: Number(moved?.redeemed ?? 0),
        adjustedCents: Number(moved?.adjusted ?? 0),
      };
    });
  }
}
