import {
  runAsSystem,
  runWithTenant,
} from '@/infra/persistence/typeorm/tenant-context.storage';
import { Injectable } from '@nestjs/common';
import {
  DataSource,
  type SelectQueryBuilder,
  type ObjectLiteral,
} from 'typeorm';
import { InvoiceOrmEntity } from '@/modules/invoice/infra/invoice.orm-entity';
import { CertificateOrmEntity } from '@/modules/certificate/infra/certificate.orm-entity';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { CompanyFiscalProfileOrmEntity } from '@/modules/company/infra/company-fiscal-profile.orm-entity';
import { WebhookDeliveryOrmEntity } from '@/modules/webhooks-config/infra/webhook-delivery.orm-entity';
import { AccountAuditEventOrmEntity } from '@/modules/account-audit/infra/account-audit-event.orm-entity';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import { NfeNumberSequenceOrmEntity } from '@/modules/nfe/infra/nfe-number-sequence.orm-entity';
import { PaymentIntentOrmEntity } from '@/modules/billing/infra/payment-intent.orm-entity';
import { previousMonth } from '@/modules/invoice/application/package/package-month';
import { brtMonthWindow } from '@/modules/lifecycle-emails/brt-time';
import { ImportOrmEntity } from '@/modules/import/infra/import.orm-entity';
import { TenantBillingOrmEntity } from './entities/tenant-billing.orm-entity';
import { InvoiceReceivableOrmEntity } from '@/modules/receivables/infra/invoice-receivable.orm-entity';
import { FreightNoteSyncStateOrmEntity } from '@/modules/freight-notes/infra/freight-note.orm-entity';
import { PurchaseNoteSyncStateOrmEntity } from '@/modules/purchase-notes/infra/purchase-note-sync-state.orm-entity';
import { PurchaseNoteOrmEntity } from '@/modules/purchase-notes/infra/purchase-note.orm-entity';

export type TenantWork =
  | 'invoice-recovery'
  | 'manual-review-sweep'
  | 'nfe-manual-review-sweep'
  | 'stalled-queued'
  | 'import-emitting'
  | 'certificate-expiry'
  | 'portal-sync'
  | 'mei-limit'
  | 'webhook-delivery'
  | 'plan-expiry'
  | 'plan-grant-ending'
  | 'renewal-notices'
  | 'nonpayment'
  | 'billing-reconciliation'
  | 'accountant-package'
  | 'receivable-reminders'
  | 'purchase-notes-sync'
  | 'purchase-notes-xml-queue'
  | 'fiscal-events-digest'
  | 'freight-notes-sync'
  | 'account-audit-retention'
  | 'nfe-number-gaps'
  | 'lifecycle-monthly-summary'
  | 'lifecycle-weekly-summary'
  | 'lifecycle-payment-pending';

/** Worker orchestration only: discover owner IDs, then enter a scoped operation. */
@Injectable()
export class TenantWorkDiscovery {
  constructor(private readonly database: DataSource) {}
  async visit(
    kind: TenantWork,
    work: (tenantId: string) => Promise<void>,
  ): Promise<void> {
    let after = '00000000-0000-0000-0000-000000000000';
    for (;;) {
      const owners = await this.discover(kind, after);
      for (const tenantId of owners)
        await runWithTenant(tenantId, () => work(tenantId));
      if (owners.length < 100) return;
      after = owners[owners.length - 1];
    }
  }
  async discover(kind: TenantWork, after: string): Promise<string[]> {
    return runAsSystem('worker-discovery', async () => {
      const now = new Date();
      let query: SelectQueryBuilder<ObjectLiteral>;
      let owner = 'work.tenant_id';
      if (kind === 'invoice-recovery') {
        query = this.database
          .getRepository(InvoiceOrmEntity)
          .createQueryBuilder('work')
          .where(
            "work.status IN ('processing','reconciliation_required','authorized')",
          );
      } else if (kind === 'manual-review-sweep') {
        query = this.database
          .getRepository(InvoiceOrmEntity)
          .createQueryBuilder('work')
          .where("work.status = 'manual_review'");
      } else if (kind === 'nfe-manual-review-sweep') {
        query = this.database
          .getRepository(NfeDocumentOrmEntity)
          .createQueryBuilder('work')
          .where("work.status = 'manual_review'");
      } else if (kind === 'stalled-queued') {
        // Invoices still `queued` after the outbox should have released them.
        query = this.database
          .getRepository(InvoiceOrmEntity)
          .createQueryBuilder('work')
          .where(
            "work.status = 'queued' AND work.created_at < :stalledBefore",
            {
              stalledBefore: new Date(now.getTime() - 30 * 60_000),
            },
          );
      } else if (kind === 'import-emitting') {
        query = this.database
          .getRepository(ImportOrmEntity)
          .createQueryBuilder('work')
          .where("work.status = 'emitting'");
      } else if (kind === 'certificate-expiry') {
        owner = 'company.tenant_id';
        query = this.database
          .getRepository(CertificateOrmEntity)
          .createQueryBuilder('work')
          .innerJoin(
            CompanyOrmEntity,
            'company',
            'company.id = work.company_id',
          )
          .where(
            "work.status = 'active' AND work.deleted_at IS NULL AND work.valid_until <= :now",
            { now },
          );
      } else if (kind === 'receivable-reminders') {
        // Open receivables that asked for reminders, due from 30 days ago to tomorrow.
        query = this.database
          .getRepository(InvoiceReceivableOrmEntity)
          .createQueryBuilder('work')
          .where(
            "work.status = 'open' AND work.remind = true AND work.customer_email IS NOT NULL AND work.reminder_stage < 3 AND work.due_date BETWEEN (now() AT TIME ZONE 'America/Sao_Paulo')::date - 30 AND (now() AT TIME ZONE 'America/Sao_Paulo')::date + 1",
          );
      } else if (kind === 'purchase-notes-sync') {
        // Companies that turned the automatic search on and whose one-hour wait of the SEFAZ is over.
        query = this.database
          .getRepository(PurchaseNoteSyncStateOrmEntity)
          .createQueryBuilder('work')
          .where(
            'work.auto_sync = true AND (work.next_allowed_at IS NULL OR work.next_allowed_at <= :now)',
            { now },
          );
      } else if (kind === 'purchase-notes-xml-queue') {
        // Companies with purchase notes waiting in the queue of full XML requests.
        query = this.database
          .getRepository(PurchaseNoteOrmEntity)
          .createQueryBuilder('work')
          .where('work.xml_requested_at IS NOT NULL');
      } else if (kind === 'freight-notes-sync') {
        // Companies that turned the automatic CT-e search on and whose one-hour wait is over.
        query = this.database
          .getRepository(FreightNoteSyncStateOrmEntity)
          .createQueryBuilder('work')
          .where(
            'work.auto_sync = true AND (work.next_allowed_at IS NULL OR work.next_allowed_at <= :now)',
            { now },
          );
      } else if (kind === 'fiscal-events-digest') {
        // Live companies that turned on the daily summary of the events of their notes.
        query = this.database
          .getRepository(PurchaseNoteSyncStateOrmEntity)
          .createQueryBuilder('work')
          .where("work.events_digest = true AND work.environment = 'live'");
      } else if (kind === 'accountant-package') {
        query = this.database
          .getRepository(CompanyOrmEntity)
          .createQueryBuilder('work')
          .where(
            "work.accountant_email IS NOT NULL AND work.environment = 'live' AND work.deleted_at IS NULL",
          );
      } else if (kind === 'lifecycle-monthly-summary') {
        // Workspaces that issued a live invoice in the month that ended.
        const { start, end } = brtMonthWindow(previousMonth(now));
        query = this.database
          .getRepository(InvoiceOrmEntity)
          .createQueryBuilder('work')
          .where(
            "work.environment = 'live' AND work.status = 'authorized' AND work.authorized_at >= :start AND work.authorized_at < :end",
            { start, end },
          );
      } else if (kind === 'lifecycle-weekly-summary') {
        // Every workspace that has set up a company (live or test): the weekly summary goes to all of
        // them, and a quiet week gets the short version. Companies, not invoices, so idle workspaces are reached.
        query = this.database
          .getRepository(CompanyOrmEntity)
          .createQueryBuilder('work')
          .where('work.deleted_at IS NULL');
      } else if (kind === 'lifecycle-payment-pending') {
        // Checkouts started 1 to 3 days ago that are still unpaid.
        query = this.database
          .getRepository(PaymentIntentOrmEntity)
          .createQueryBuilder('work')
          .where(
            "work.status IN ('pending', 'expired') AND work.created_at <= :from AND work.created_at >= :until",
            {
              from: new Date(now.getTime() - 24 * 3_600_000),
              until: new Date(now.getTime() - 72 * 3_600_000),
            },
          );
      } else if (kind === 'account-audit-retention') {
        query = this.database
          .getRepository(AccountAuditEventOrmEntity)
          .createQueryBuilder('work')
          .where("work.occurred_at < now() - interval '365 days'");
      } else if (kind === 'nfe-number-gaps') {
        query = this.database
          .getRepository(NfeNumberSequenceOrmEntity)
          .createQueryBuilder('work')
          .where('work.current_number > 0');
      } else if (kind === 'portal-sync') {
        // Workspaces with a certificate that can still sign: the only ones the portal answers.
        owner = 'company.tenant_id';
        query = this.database
          .getRepository(CertificateOrmEntity)
          .createQueryBuilder('work')
          .innerJoin(
            CompanyOrmEntity,
            'company',
            'company.id = work.company_id',
          )
          .where(
            "work.status = 'active' AND work.deleted_at IS NULL AND work.valid_until > :now AND company.deleted_at IS NULL",
            { now },
          );
      } else if (kind === 'mei-limit') {
        // Workspaces with a live company whose current fiscal profile is MEI.
        owner = 'company.tenant_id';
        query = this.database
          .getRepository(CompanyFiscalProfileOrmEntity)
          .createQueryBuilder('work')
          .innerJoin(
            CompanyOrmEntity,
            'company',
            'company.id = work.company_id',
          )
          .where(
            "work.valid_until IS NULL AND work.tax_regime = 'MEI' AND company.environment = 'live' AND company.deleted_at IS NULL",
          );
      } else if (kind === 'webhook-delivery') {
        query = this.database
          .getRepository(WebhookDeliveryOrmEntity)
          .createQueryBuilder('work')
          .where(
            "work.status IN ('pending','delayed','manual_retry') AND work.next_retry_at <= :now",
            { now },
          );
      } else {
        query = this.database
          .getRepository(TenantBillingOrmEntity)
          .createQueryBuilder('work');
        if (kind === 'plan-expiry')
          query.where('work.current_period_end < :now', { now });
        else if (kind === 'plan-grant-ending')
          query.where(
            'work.complimentary_since IS NOT NULL AND work.complimentary_until > :now AND work.complimentary_until <= :soon',
            { now, soon: new Date(now.getTime() + 7 * 86_400_000) },
          );
        else if (kind === 'renewal-notices')
          // Paid plans due within 61 days or still inside the grace (30 days at most).
          query.where(
            "work.stripe_status IN ('active','past_due') AND work.paid_until > :from AND work.paid_until <= :to",
            {
              from: new Date(now.getTime() - 31 * 86_400_000),
              to: new Date(now.getTime() + 61 * 86_400_000),
            },
          );
        else if (kind === 'nonpayment')
          // Paid plans past their due date, not set to end; older than the longest grace plus
          // the longest wait and the catch-up window are left alone.
          query.where(
            "work.stripe_status IN ('active','past_due') AND NOT work.cancel_at_period_end AND work.paid_until <= :now AND work.paid_until > :from",
            { now, from: new Date(now.getTime() - 130 * 86_400_000) },
          );
        else query.where('work.stripe_customer_id IS NOT NULL');
      }
      const rows = await query
        .select(owner, 'tenantId')
        .distinct(true)
        .andWhere(`${owner} > :after`, { after })
        .orderBy(owner, 'ASC')
        .limit(100)
        .getRawMany<{ tenantId: string }>();
      return rows.map((row) => row.tenantId);
    });
  }
}
