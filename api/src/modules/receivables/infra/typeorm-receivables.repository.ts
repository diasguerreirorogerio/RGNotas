import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  runAsSystem,
  runWithTenant,
} from '@/infra/persistence/typeorm/tenant-context.storage';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  ReceivablesRepository,
  type NewReceivable,
  type PixAccount,
  type PixProvider,
  type Receivable,
  type ReceivableDocumentType,
  type ReceivablePaidVia,
  type ReceivableQuery,
  type ReceivableSummary,
  type ReminderStage,
} from '../domain/receivable';
import { InvoiceReceivableOrmEntity } from './invoice-receivable.orm-entity';
import { TenantPixAccountOrmEntity } from './tenant-pix-account.orm-entity';

interface AccountRow {
  id: string;
  tenant_id: string;
  environment: string;
  provider: string;
  app_id_encrypted: string;
  webhook_token_hash: string;
  webhook_ready: boolean;
  updated_at: Date;
}

interface ReceivableRow {
  id: string;
  tenant_id: string;
  environment: string;
  company_id: string;
  document_type: string;
  document_id: string;
  document_number: string | null;
  amount_cents: string;
  due_date: string | Date;
  status: string;
  paid_at: Date | null;
  paid_via: string | null;
  customer_name: string | null;
  customer_email: string | null;
  pix_correlation_id: string | null;
  pix_br_code: string | null;
  pix_qr_code_image: string | null;
  pix_payment_link: string | null;
  pix_expires_at: Date | null;
  billet_charge_id: string | null;
  billet_custom_id: string | null;
  billet_barcode: string | null;
  billet_link: string | null;
  billet_pdf_url: string | null;
  billet_notify_hash: string | null;
  remind: boolean;
  reminder_stage: number;
  last_reminder_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/** UPDATE ... RETURNING resolves to [rows, affected] in the pg driver. */
function rowsOf<T>(result: T[] | [T[], number]): T[] {
  return (Array.isArray(result[0]) ? result[0] : result) as T[];
}

const day = (value: string | Date): string =>
  typeof value === 'string'
    ? value.slice(0, 10)
    : value.toISOString().slice(0, 10);

@Injectable()
export class TypeormReceivablesRepository extends ReceivablesRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private accounts(): string {
    return this.dataSource.getMetadata(TenantPixAccountOrmEntity).tablePath;
  }

  private receivables(): string {
    return this.dataSource.getMetadata(InvoiceReceivableOrmEntity).tablePath;
  }

  pixAccount(
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<PixAccount | null> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.query<AccountRow[]>(
        `SELECT * FROM ${this.accounts()} WHERE tenant_id = $1 AND environment = $2`,
        [tenantId, environment],
      );
      return rows[0] ? this.toAccount(rows[0]) : null;
    });
  }

  pixAccountById(id: string): Promise<PixAccount | null> {
    return runAsSystem('pix-charge-webhook', async () => {
      const rows = await this.dataSource.query<AccountRow[]>(
        `SELECT * FROM ${this.accounts()} WHERE id = $1`,
        [id],
      );
      return rows[0] ? this.toAccount(rows[0]) : null;
    });
  }

  savePixAccount(input: {
    tenantId: string;
    environment: ExecutionEnvironment;
    provider: PixProvider;
    appIdEncrypted: string;
    webhookTokenHash: string;
    webhookReady: boolean;
  }): Promise<PixAccount> {
    return runWithTenant(input.tenantId, async () => {
      const rows = await this.dataSource.query<AccountRow[]>(
        `INSERT INTO ${this.accounts()} (tenant_id, environment, app_id_encrypted, webhook_token_hash, webhook_ready, provider)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, environment) DO UPDATE SET provider = EXCLUDED.provider, app_id_encrypted = EXCLUDED.app_id_encrypted,
           webhook_token_hash = EXCLUDED.webhook_token_hash, webhook_ready = EXCLUDED.webhook_ready, updated_at = now()
         RETURNING *`,
        [
          input.tenantId,
          input.environment,
          input.appIdEncrypted,
          input.webhookTokenHash,
          input.webhookReady,
          input.provider,
        ],
      );
      return this.toAccount(rows[0]);
    });
  }

  deletePixAccount(
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<void> {
    return runWithTenant(tenantId, async () => {
      await this.dataSource.query(
        `DELETE FROM ${this.accounts()} WHERE tenant_id = $1 AND environment = $2`,
        [tenantId, environment],
      );
    });
  }

  openFor(
    tenantId: string,
    documentType: ReceivableDocumentType,
    documentId: string,
  ): Promise<Receivable | null> {
    return this.one(
      tenantId,
      `tenant_id = $1 AND document_type = $2 AND document_id = $3 AND status = 'open'`,
      [tenantId, documentType, documentId],
    );
  }

  latestFor(
    tenantId: string,
    documentType: ReceivableDocumentType,
    documentId: string,
  ): Promise<Receivable | null> {
    return this.one(
      tenantId,
      `tenant_id = $1 AND document_type = $2 AND document_id = $3`,
      [tenantId, documentType, documentId],
    );
  }

  private one(
    tenantId: string,
    where: string,
    params: unknown[],
  ): Promise<Receivable | null> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.query<ReceivableRow[]>(
        `SELECT * FROM ${this.receivables()} WHERE ${where} ORDER BY (status = 'open') DESC, created_at DESC LIMIT 1`,
        params,
      );
      return rows[0] ? this.toReceivable(rows[0]) : null;
    });
  }

  create(input: NewReceivable): Promise<Receivable> {
    return runWithTenant(input.tenantId, async () => {
      const rows = await this.dataSource.query<ReceivableRow[]>(
        `INSERT INTO ${this.receivables()} (tenant_id, environment, company_id, document_type, document_id, document_number,
           amount_cents, due_date, customer_name, customer_email, pix_correlation_id, pix_br_code, pix_qr_code_image,
           pix_payment_link, pix_expires_at, remind, billet_charge_id, billet_custom_id, billet_barcode, billet_link,
           billet_pdf_url, billet_notify_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
         RETURNING *`,
        [
          input.tenantId,
          input.environment,
          input.companyId,
          input.documentType,
          input.documentId,
          input.documentNumber,
          input.amountCents,
          input.dueDate,
          input.customerName?.slice(0, 200) ?? null,
          input.customerEmail,
          input.pix?.correlationId ?? null,
          input.pix?.brCode ?? null,
          input.pix?.qrCodeImage ?? null,
          input.pix?.paymentLink ?? null,
          input.pix?.expiresAt ?? null,
          input.remind ?? false,
          input.billet?.chargeId ?? null,
          input.billet?.customId ?? null,
          input.billet?.barcode.slice(0, 60) ?? null,
          input.billet?.link ?? null,
          input.billet?.pdfUrl ?? null,
          input.billet?.notifyTokenHash ?? null,
        ],
      );
      return this.toReceivable(rows[0]);
    });
  }

  byCorrelationId(correlationId: string): Promise<Receivable | null> {
    return runAsSystem('pix-charge-webhook', async () => {
      const rows = await this.dataSource.query<ReceivableRow[]>(
        `SELECT * FROM ${this.receivables()} WHERE pix_correlation_id = $1`,
        [correlationId],
      );
      return rows[0] ? this.toReceivable(rows[0]) : null;
    });
  }

  byBilletCustomId(customId: string): Promise<Receivable | null> {
    return runAsSystem('pix-charge-webhook', async () => {
      const rows = await this.dataSource.query<ReceivableRow[]>(
        `SELECT * FROM ${this.receivables()} WHERE billet_custom_id = $1`,
        [customId],
      );
      return rows[0] ? this.toReceivable(rows[0]) : null;
    });
  }

  markPaid(
    id: string,
    tenantId: string,
    paidAt: Date,
    via: ReceivablePaidVia,
  ): Promise<boolean> {
    return runWithTenant(tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<Array<{ id: string }>>(
          `UPDATE ${this.receivables()} SET status = 'paid', paid_at = $3, paid_via = $4, updated_at = now()
           WHERE id = $1 AND tenant_id = $2 AND status = 'open' RETURNING id`,
          [id, tenantId, paidAt, via],
        ),
      );
      return rows.length > 0;
    });
  }

  cancel(id: string, tenantId: string): Promise<boolean> {
    return runWithTenant(tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<Array<{ id: string }>>(
          `UPDATE ${this.receivables()} SET status = 'cancelled', updated_at = now()
           WHERE id = $1 AND tenant_id = $2 AND status = 'open' RETURNING id`,
          [id, tenantId],
        ),
      );
      return rows.length > 0;
    });
  }

  byId(id: string, tenantId: string): Promise<Receivable | null> {
    return this.one(tenantId, 'id = $1 AND tenant_id = $2', [id, tenantId]);
  }

  list(
    tenantId: string,
    environment: ExecutionEnvironment,
    query: ReceivableQuery,
  ): Promise<{ items: Receivable[]; total: number }> {
    return runWithTenant(tenantId, async () => {
      const params: unknown[] = [tenantId, environment];
      const where = ['tenant_id = $1', 'environment = $2'];
      const param = (value: unknown): string => {
        params.push(value);
        return `$${params.length}`;
      };
      if (query.filter === 'open') where.push("status = 'open'");
      if (query.filter === 'paid') where.push("status = 'paid'");
      if (query.filter === 'cancelled') where.push("status = 'cancelled'");
      if (query.filter === 'overdue')
        where.push(
          `status = 'open' AND due_date < ${param(query.today)}::date`,
        );
      if (query.companyId) where.push(`company_id = ${param(query.companyId)}`);
      if (query.search) {
        const term = param(`%${escapeLike(query.search)}%`);
        where.push(
          `(customer_name ILIKE ${term} OR document_number ILIKE ${term})`,
        );
      }
      const order =
        query.filter === 'paid'
          ? 'paid_at DESC, id'
          : query.filter === 'open' || query.filter === 'overdue'
            ? 'due_date ASC, created_at ASC, id'
            : "(status = 'open') DESC, due_date DESC, id";
      const clause = where.join(' AND ');
      const [count] = await this.dataSource.query<Array<{ total: string }>>(
        `SELECT count(*)::text AS total FROM ${this.receivables()} WHERE ${clause}`,
        params,
      );
      const limit = param(query.limit);
      const offset = param(query.offset);
      const rows = await this.dataSource.query<ReceivableRow[]>(
        `SELECT * FROM ${this.receivables()} WHERE ${clause} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
        params,
      );
      return {
        items: rows.map((row) => this.toReceivable(row)),
        total: Number(count?.total ?? 0),
      };
    });
  }

  summary(
    tenantId: string,
    environment: ExecutionEnvironment,
    today: string,
  ): Promise<ReceivableSummary> {
    return runWithTenant(tenantId, async () => {
      const month = `(date_trunc('month', $3::date) AT TIME ZONE 'America/Sao_Paulo')`;
      const [row] = await this.dataSource.query<Array<Record<string, string>>>(
        `SELECT
           count(*) FILTER (WHERE status = 'open')::text AS open_count,
           COALESCE(sum(amount_cents) FILTER (WHERE status = 'open'), 0)::text AS open_cents,
           count(*) FILTER (WHERE status = 'open' AND due_date < $3::date)::text AS overdue_count,
           COALESCE(sum(amount_cents) FILTER (WHERE status = 'open' AND due_date < $3::date), 0)::text AS overdue_cents,
           count(*) FILTER (WHERE status = 'open' AND due_date >= $3::date AND due_date < $3::date + 7)::text AS soon_count,
           COALESCE(sum(amount_cents) FILTER (WHERE status = 'open' AND due_date >= $3::date AND due_date < $3::date + 7), 0)::text AS soon_cents,
           count(*) FILTER (WHERE status = 'paid' AND paid_at >= ${month})::text AS paid_count,
           COALESCE(sum(amount_cents) FILTER (WHERE status = 'paid' AND paid_at >= ${month}), 0)::text AS paid_cents
         FROM ${this.receivables()} WHERE tenant_id = $1 AND environment = $2`,
        [tenantId, environment, today],
      );
      const pair = (count: string, cents: string) => ({
        count: Number(row?.[count] ?? 0),
        cents: Number(row?.[cents] ?? 0),
      });
      return {
        open: pair('open_count', 'open_cents'),
        overdue: pair('overdue_count', 'overdue_cents'),
        dueSoon: pair('soon_count', 'soon_cents'),
        paidThisMonth: pair('paid_count', 'paid_cents'),
      };
    });
  }

  setRemind(
    id: string,
    tenantId: string,
    remind: boolean,
  ): Promise<Receivable | null> {
    return runWithTenant(tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<ReceivableRow[]>(
          `UPDATE ${this.receivables()} SET remind = $3, updated_at = now()
           WHERE id = $1 AND tenant_id = $2 RETURNING *`,
          [id, tenantId, remind],
        ),
      );
      return rows[0] ? this.toReceivable(rows[0]) : null;
    });
  }

  remindable(
    tenantId: string,
    from: string,
    to: string,
  ): Promise<Receivable[]> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.query<ReceivableRow[]>(
        `SELECT * FROM ${this.receivables()}
         WHERE tenant_id = $1 AND status = 'open' AND remind AND customer_email IS NOT NULL
           AND due_date BETWEEN $2::date AND $3::date AND reminder_stage < 3
         ORDER BY due_date, id LIMIT 500`,
        [tenantId, from, to],
      );
      return rows.map((row) => this.toReceivable(row));
    });
  }

  claimReminder(
    id: string,
    tenantId: string,
    stage: ReminderStage,
  ): Promise<boolean> {
    return runWithTenant(tenantId, async () => {
      const rows = rowsOf(
        await this.dataSource.query<Array<{ id: string }>>(
          `UPDATE ${this.receivables()} SET reminder_stage = $3, last_reminder_at = now(), updated_at = now()
           WHERE id = $1 AND tenant_id = $2 AND status = 'open' AND reminder_stage < $3 RETURNING id`,
          [id, tenantId, stage],
        ),
      );
      return rows.length > 0;
    });
  }

  private toAccount(row: AccountRow): PixAccount {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      environment: row.environment as ExecutionEnvironment,
      provider: row.provider === 'efi' ? 'efi' : 'woovi',
      appIdEncrypted: row.app_id_encrypted,
      webhookTokenHash: row.webhook_token_hash,
      webhookReady: row.webhook_ready,
      updatedAt: row.updated_at,
    };
  }

  private toReceivable(row: ReceivableRow): Receivable {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      environment: row.environment as ExecutionEnvironment,
      companyId: row.company_id,
      documentType: row.document_type as ReceivableDocumentType,
      documentId: row.document_id,
      documentNumber: row.document_number,
      amountCents: Number(row.amount_cents),
      dueDate: day(row.due_date),
      status: row.status as Receivable['status'],
      paidAt: row.paid_at,
      paidVia: row.paid_via as Receivable['paidVia'],
      customerName: row.customer_name,
      customerEmail: row.customer_email,
      pix:
        row.pix_correlation_id && row.pix_br_code
          ? {
              correlationId: row.pix_correlation_id,
              brCode: row.pix_br_code,
              qrCodeImage: row.pix_qr_code_image,
              paymentLink: row.pix_payment_link,
              expiresAt: row.pix_expires_at,
            }
          : null,
      billet:
        row.billet_charge_id && row.billet_custom_id && row.billet_barcode
          ? {
              chargeId: Number(row.billet_charge_id),
              customId: row.billet_custom_id,
              barcode: row.billet_barcode,
              link: row.billet_link,
              pdfUrl: row.billet_pdf_url,
              notifyTokenHash: row.billet_notify_hash,
            }
          : null,
      remind: row.remind,
      reminderStage: Number(row.reminder_stage ?? 0) as ReminderStage,
      lastReminderAt: row.last_reminder_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

/** `%` and `_` typed by the person are literal in ILIKE. */
function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, (c) => `\\${c}`);
}
