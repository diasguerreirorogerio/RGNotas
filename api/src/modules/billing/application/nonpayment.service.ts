import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { nonpaymentEmail } from '@/infra/external/email/email-templates';
import { TenantSuspensionService } from '@/modules/auth/infra/tenant-suspension.service';
import { EmailService } from '@/modules/email/application/email.service';
import { LifecycleEmailLedger } from '@/modules/lifecycle-emails/infra/lifecycle-email.ledger';
import { PaymentSettingsService } from '@/modules/payment-settings/application/payment-settings.service';
import { BillingRepository } from '../domain/billing.repository';
import {
  hasComplimentaryAccess,
  hasPaidAccess,
} from '../domain/billing-policy';
import {
  NONPAYMENT_SUSPENSION_REASON,
  nonpaymentStage,
} from '../domain/nonpayment';
import {
  PLAN_PAYMENT_CONFIRMED,
  type PlanPaymentConfirmedEvent,
} from '../domain/plan-payment-confirmed.event';
import { brtDay, formatBrl, formatBrtDate } from '../domain/renewal-invoice';
import {
  RenewalInvoiceService,
  type RenewalContext,
} from './renewal-invoice.service';

/** The confirmation may still be committing when the event arrives: look again a little later. */
const REACTIVATION_WAITS_MS = [0, 2_000, 10_000];

export type NonpaymentResult =
  | 'off'
  | 'not-subscribed'
  | 'already-suspended'
  | 'nothing-due'
  | 'already-sent'
  | 'no-recipient'
  | 'sent'
  | 'suspended';

/**
 * Unpaid plans after the grace (Admin → Cobrança → "Suspender após"): an e-mail when the plan is
 * paused, a warning a few days before the suspension, then the account is suspended (dashboard,
 * API and MCP; the billing page stays open) and told so. Paying lifts it by itself: right after a
 * Pix payment and, for the card, on the next pass after the processor reports the payment.
 * The platform admin's own suspension is never touched.
 */
@Injectable()
export class NonpaymentService {
  private readonly logger = new Logger(NonpaymentService.name);

  constructor(
    private readonly billing: BillingRepository,
    private readonly invoices: RenewalInvoiceService,
    private readonly settings: PaymentSettingsService,
    private readonly suspensions: TenantSuspensionService,
    private readonly email: EmailService,
    private readonly ledger: LifecycleEmailLedger,
  ) {}

  /** The daily pass for one workspace. Safe to run many times: each step happens once. */
  async process(tenantId: string, now = new Date()): Promise<NonpaymentResult> {
    const config = this.settings.renewalNoticeConfig();
    if (config.suspendDays <= 0) return 'off';
    if (this.suspensions.isSuspended(tenantId)) return 'already-suspended';
    const context = await this.invoices.context(tenantId, now);
    if (!context) return 'not-subscribed';
    const { billing } = await this.billing.current(tenantId, now);
    // A plan set to end (cancelled by the person) just ends: nothing is owed.
    if (!billing || billing.cancelAtPeriodEnd) return 'not-subscribed';
    if (hasPaidAccess(billing.stripeStatus, billing.paidUntil, now))
      return 'nothing-due';
    const dueDay = brtDay(context.paidUntil);
    const stage = nonpaymentStage({
      dueDay,
      today: brtDay(now),
      graceDays: config.graceDays,
      suspendDays: config.suspendDays,
    });
    if (!stage) return 'nothing-due';
    if (stage.kind === 'suspend') {
      if (
        !(await this.suspensions.suspendForNonpayment(
          tenantId,
          NONPAYMENT_SUSPENSION_REASON,
        ))
      )
        return 'already-suspended';
      this.logger.warn({
        event: 'account_suspended_nonpayment',
        tenantId,
        dueDay,
      });
      try {
        await this.notify(tenantId, context, 'suspended', stage.suspendDay);
      } catch (error) {
        // The suspension stands; the dashboard says why.
        this.logger.warn({
          event: 'nonpayment_notice_failed',
          tenantId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return 'suspended';
    }
    return this.notify(tenantId, context, stage.kind, stage.suspendDay);
  }

  /**
   * Lifts a suspension for nonpayment once nothing is owed any more: the plan is paid (inside its
   * period or grace), granted by the platform admin, or moved to the free plan.
   */
  async reactivateIfSettled(
    tenantId: string,
    now = new Date(),
  ): Promise<boolean> {
    if (this.suspensions.kindOf(tenantId) !== 'nonpayment') return false;
    const { plan, billing } = await this.billing.current(tenantId, now);
    const settled =
      plan.slug === 'free' ||
      plan.slug === 'self-hosted' ||
      hasComplimentaryAccess(
        billing?.complimentarySince ?? null,
        billing?.complimentaryUntil ?? null,
        now,
      ) ||
      hasPaidAccess(
        billing?.stripeStatus ?? null,
        billing?.paidUntil ?? null,
        now,
      );
    if (!settled) return false;
    if (!(await this.suspensions.reactivateAfterPayment(tenantId)))
      return false;
    this.logger.log({
      event: 'account_reactivated_after_payment',
      tenantId,
      plan: plan.slug,
    });
    return true;
  }

  @OnEvent(PLAN_PAYMENT_CONFIRMED)
  async onPlanPaymentConfirmed(
    event: PlanPaymentConfirmedEvent,
  ): Promise<void> {
    if (this.suspensions.kindOf(event.tenantId) !== 'nonpayment') return;
    try {
      for (const wait of REACTIVATION_WAITS_MS) {
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        const lifted = await runWithTenant(event.tenantId, () =>
          this.reactivateIfSettled(event.tenantId),
        );
        if (lifted) return;
      }
    } catch (error) {
      // The periodic pass lifts it a few minutes later.
      this.logger.warn({
        event: 'nonpayment_reactivation_failed',
        tenantId: event.tenantId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async notify(
    tenantId: string,
    context: RenewalContext,
    stage: 'paused' | 'warning' | 'suspended',
    suspendDay: string,
  ): Promise<NonpaymentResult> {
    if (context.recipients.length === 0) return 'no-recipient';
    const period = `${brtDay(context.paidUntil)}:${stage}`;
    if (!(await this.ledger.claim(tenantId, 'nonpayment', period)))
      return 'already-sent';
    try {
      const message = nonpaymentEmail({
        stage,
        planName: context.planName,
        amount: formatBrl(context.amountCents),
        dueDate: formatBrtDate(context.paidUntil),
        suspendDate: formatBrtDate(new Date(`${suspendDay}T12:00:00-03:00`)),
        payUrl: this.invoices.billingUrl(),
      });
      for (const address of context.recipients)
        await this.email.enqueueNotice(address, message);
    } catch (error) {
      await this.ledger.release(tenantId, 'nonpayment', period);
      throw error;
    }
    this.logger.log({ event: 'nonpayment_notice_sent', tenantId, stage });
    return 'sent';
  }
}
