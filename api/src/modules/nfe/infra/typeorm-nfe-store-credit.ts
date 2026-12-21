import { Injectable, Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import { todayInSaoPaulo } from '@/modules/invoice-schedule/domain/recurrence';
import { CustomerOrmEntity } from '@/modules/invoice/infra/customer.orm-entity';
import { InvoiceReceivableOrmEntity } from '@/modules/receivables/infra/invoice-receivable.orm-entity';
import type { NfeDocumentProps } from '../domain/nfe-document';
import type { NfeStatus } from '../domain/nfe-status';
import {
  STOCK_BACK_STATUSES,
  STOCK_OUT_STATUSES,
} from '../domain/nfe-stock.port';
import {
  DEFAULT_CREDIT_DAYS,
  NfeStoreCreditPort,
  addDays,
  storeCreditCents,
} from '../domain/nfe-store-credit.port';

/**
 * The receivable of a fiado sale. Created once per note (a note whose store-credit receivable was
 * paid or is open never gets a second one), due in the customer's days (30 when none), and
 * cancelled while still open when the note is cancelled or refused.
 */
@Injectable()
export class TypeormNfeStoreCredit extends NfeStoreCreditPort {
  private readonly logger = new Logger(TypeormNfeStoreCredit.name);
  /** Replaced in tests to fix "today". */
  now: () => Date = () => new Date();

  constructor(private readonly db: TypeOrmRepositoryHelper) {
    super();
  }

  async settle(document: NfeDocumentProps, to: NfeStatus): Promise<void> {
    if (!STOCK_OUT_STATUSES.has(to) && !STOCK_BACK_STATUSES.has(to)) return;
    const cents = storeCreditCents(document);
    if (cents <= 0) return;
    const manager = this.db.manager();
    const inTransaction = manager.queryRunner?.isTransactionActive === true;
    // A savepoint keeps a receivable problem from aborting the fiscal transition.
    if (inTransaction) await manager.query('SAVEPOINT nfe_store_credit');
    try {
      if (STOCK_OUT_STATUSES.has(to)) await this.open(manager, document, cents);
      else await this.cancel(manager, document);
      if (inTransaction)
        await manager.query('RELEASE SAVEPOINT nfe_store_credit');
    } catch (error) {
      if (inTransaction)
        await manager.query('ROLLBACK TO SAVEPOINT nfe_store_credit');
      this.logger.warn(
        `Could not record the store credit of NF-e ${document.id}: ${String(error)}`,
      );
    }
  }

  private receivables(manager: EntityManager): string {
    return manager.connection.getMetadata(InvoiceReceivableOrmEntity).tablePath;
  }

  private customers(manager: EntityManager): string {
    return manager.connection.getMetadata(CustomerOrmEntity).tablePath;
  }

  private async open(
    manager: EntityManager,
    document: NfeDocumentProps,
    cents: number,
  ): Promise<void> {
    const taxId = document.recipient?.taxId ?? '';
    if (!taxId) {
      this.logger.warn(
        `NF-e ${document.id} was sold on store credit without a customer document: no receivable`,
      );
      return;
    }
    const [customer] = await manager.query<
      Array<{ credit_days: number | null; name: string; email: string | null }>
    >(
      `SELECT credit_days, name, email FROM ${this.customers(manager)} WHERE tenant_id = $1 AND environment = $2 AND tax_id = $3`,
      [document.tenantId, document.environment, taxId],
    );
    const due = addDays(
      todayInSaoPaulo(this.now()),
      customer?.credit_days ?? DEFAULT_CREDIT_DAYS,
    );
    const table = this.receivables(manager);
    await manager.query(
      `INSERT INTO ${table} (tenant_id, environment, company_id, document_type, document_id, document_number, amount_cents, due_date,
         customer_name, customer_email, customer_tax_id, store_credit)
       SELECT $1::uuid, $2::varchar, $3::uuid, $4::varchar, $5::uuid, $6::varchar, $7::bigint, $8::date, $9::varchar, $10::varchar, $11::varchar, true
       WHERE NOT EXISTS (
         SELECT 1 FROM ${table} WHERE tenant_id = $1::uuid AND document_type = $4::varchar AND document_id = $5::uuid AND (store_credit OR status = 'open') AND status <> 'cancelled'
       )`,
      [
        document.tenantId,
        document.environment,
        document.companyId,
        document.model === 65 ? 'nfce' : 'nfe',
        document.id,
        document.number === null ? null : String(document.number),
        cents,
        due,
        document.recipient?.name || customer?.name || null,
        document.recipient?.email ?? customer?.email ?? null,
        taxId,
      ],
    );
  }

  private async cancel(
    manager: EntityManager,
    document: NfeDocumentProps,
  ): Promise<void> {
    await manager.query(
      `UPDATE ${this.receivables(manager)} SET status = 'cancelled', updated_at = now()
       WHERE tenant_id = $1 AND document_id = $2 AND store_credit AND status = 'open'`,
      [document.tenantId, document.id],
    );
  }
}
