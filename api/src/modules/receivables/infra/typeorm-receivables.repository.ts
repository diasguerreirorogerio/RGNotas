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
  type Receivable,
  type ReceivableDocumentType,
  type ReceivablePaidVia,
} from '../domain/receivable';
import { InvoiceReceivableOrmEntity } from './invoice-receivable.orm-entity';
import { TenantPixAccountOrmEntity } from './tenant-pix-account.orm-entity';

interface AccountRow {
  id: string;
  tenant_id: string;
  environment: string;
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
    appIdEncrypted: string;
    webhookTokenHash: string;
    webhookReady: boolean;
  }): Promise<PixAccount> {
    return runWithTenant(input.tenantId, async () => {
      const rows = await this.dataSource.query<AccountRow[]>(
        `INSERT INTO ${this.accounts()} (tenant_id, environment, app_id_encrypted, webhook_token_hash, webhook_ready)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, environment) DO UPDATE SET app_id_encrypted = EXCLUDED.app_id_encrypted,
           webhook_token_hash = EXCLUDED.webhook_token_hash, webhook_ready = EXCLUDED.webhook_ready, updated_at = now()
         RETURNING *`,
        [
          input.tenantId,
          input.environment,
          input.appIdEncrypted,
          input.webhookTokenHash,
          input.webhookReady,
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
           pix_payment_link, pix_expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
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

  private toAccount(row: AccountRow): PixAccount {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      environment: row.environment as ExecutionEnvironment,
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
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
