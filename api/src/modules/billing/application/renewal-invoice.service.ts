import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import {
  paymentReceiptEmail,
  renewalInvoiceEmail,
  type RenderedEmail,
} from '@/infra/external/email/email-templates';
import { EmailService } from '@/modules/email/application/email.service';
import { TenantRecipientsService } from '@/modules/credits-alerts/tenant-recipients.service';
import { LifecycleEmailLedger } from '@/modules/lifecycle-emails/infra/lifecycle-email.ledger';
import { PaymentSettingsService } from '@/modules/payment-settings/application/payment-settings.service';
import {
  PricingService,
  type PriceLock,
} from '@/modules/plans/application/pricing.service';
import type { BillingCycle, PlanSlug } from '@/modules/plans/domain/plan';
import { BillingRepository } from '../domain/billing.repository';
import { priceLockFor } from '../domain/price-lock';
import { addUtcMonths, hasComplimentaryAccess } from '../domain/billing-policy';
import {
  PaymentIntentStore,
  type PaymentIntent,
} from '../domain/payment-intent';
import {
  brtDay,
  formatBrl,
  formatBrtDate,
  invoiceNumber,
  isAutomatic,
  paymentInstructions,
  renewalStage,
  stageKey,
  type RenewalInvoice,
  type RenewalMethod,
} from '../domain/renewal-invoice';
import { renderRenewalInvoicePdf } from '../infra/renewal-invoice-pdf';
import {
  PLAN_PAYMENT_CONFIRMED,
  type PlanPaymentConfirmedEvent,
} from '../domain/plan-payment-confirmed.event';
import { PixKeyPaymentsService } from './pix-key-payments.service';

const DAY_MS = 86_400_000;
const DEFAULT_APP_URL = 'https://rgnotas.rgconnect.tech/app';
const RECEIPT_WAITS_MS = [0, 2_000, 10_000];

/** The plan as it stands, with what the next invoice charges. */
export interface RenewalContext {
  planSlug: PlanSlug;
  planName: string;
  cycle: BillingCycle;
  paidUntil: Date;
  method: RenewalMethod;
  amountCents: number;
  recipients: string[];
  customerName: string;
}

export type RenewalSendResult =
  | 'off'
  | 'not-subscribed'
  | 'nothing-due'
  | 'already-sent'
  | 'no-recipient'
  | 'sent';

/**
 * Renewal invoices by e-mail with the PDF attached: before the due date (the days set in Admin →
 * Cobrança), on the day, the day after and on the last day of the grace. Automatic charges (card,
 * Pix Automático) get one notice before. A static Pix renewal gets its QR in the invoice. After a
 * Pix payment of the plan, a receipt.
 */
@Injectable()
export class RenewalInvoiceService {
  private readonly logger = new Logger(RenewalInvoiceService.name);

  constructor(
    private readonly billing: BillingRepository,
    private readonly intents: PaymentIntentStore,
    private readonly pixKey: PixKeyPaymentsService,
    private readonly settings: PaymentSettingsService,
    private readonly pricing: PricingService,
    private readonly email: EmailService,
    private readonly recipients: TenantRecipientsService,
    private readonly ledger: LifecycleEmailLedger,
    private readonly config: ConfigService,
  ) {}

  /** The daily pass for one workspace. Safe to run many times: each notice goes once. */
  async sendNotice(
    tenantId: string,
    now = new Date(),
  ): Promise<RenewalSendResult> {
    const config = this.settings.renewalNoticeConfig();
    if (!config.enabled) return 'off';
    const context = await this.context(tenantId, now);
    if (!context) return 'not-subscribed';
    const dueDay = brtDay(context.paidUntil);
    const stage = renewalStage({
      dueDay,
      today: brtDay(now),
      noticeDays: config.days,
      graceDays: config.graceDays,
      method: context.method,
    });
    if (!stage) return 'nothing-due';
    if (context.recipients.length === 0) return 'no-recipient';
    const period = `${dueDay}:${stageKey(stage)}`;
    if (!(await this.ledger.claim(tenantId, 'renewal-invoice', period)))
      return 'already-sent';
    try {
      const invoice = await this.invoice(tenantId, context, now, {
        createPix: true,
      });
      const pdf = await renderRenewalInvoicePdf(invoice);
      const daysLeft = Math.max(
        0,
        Math.round(
          (Date.parse(`${dueDay}T00:00:00Z`) -
            Date.parse(`${brtDay(now)}T00:00:00Z`)) /
            DAY_MS,
        ),
      );
      const message = renewalInvoiceEmail({
        stage: stage.kind,
        daysLeft,
        automatic: isAutomatic(invoice.method),
        planName: invoice.planName,
        amount: formatBrl(invoice.amountCents),
        dueDate: formatBrtDate(invoice.dueDate),
        number: invoice.number,
        instructions: paymentInstructions(invoice),
        pixCode: invoice.pixCode,
        payUrl: invoice.payUrl,
      });
      await this.deliver(
        context.recipients,
        message,
        invoice.number,
        pdf,
        'fatura',
      );
      this.logger.log({
        event: 'renewal_invoice_sent',
        tenantId,
        stage: stageKey(stage),
        method: invoice.method,
      });
      return 'sent';
    } catch (error) {
      await this.ledger.release(tenantId, 'renewal-invoice', period);
      throw error;
    }
  }

  /** The open invoice as a PDF, for the billing page; null when there is no paid plan to renew. */
  async currentPdf(
    tenantId: string,
    now = new Date(),
  ): Promise<{ filename: string; pdf: Buffer } | null> {
    const context = await this.context(tenantId, now);
    if (!context) return null;
    const invoice = await this.invoice(tenantId, context, now, {
      createPix: false,
    });
    return {
      filename: `${invoice.number}.pdf`,
      pdf: await renderRenewalInvoicePdf(invoice),
    };
  }

  /**
   * The renewal the billing page shows: due date, amount, how it is paid and whether it can be paid
   * now (a plan without automatic charge, inside the renewal window).
   */
  async summary(
    tenantId: string,
    now = new Date(),
  ): Promise<{
    planSlug: PlanSlug;
    cycle: BillingCycle;
    dueDate: Date;
    amountCents: number;
    method: RenewalMethod;
    graceDays: number;
    renewable: boolean;
  } | null> {
    const context = await this.context(tenantId, now);
    if (!context) return null;
    return {
      planSlug: context.planSlug,
      cycle: context.cycle,
      dueDate: context.paidUntil,
      amountCents: context.amountCents,
      method: context.method,
      graceDays: this.settings.renewalNoticeConfig().graceDays,
      renewable:
        !isAutomatic(context.method) &&
        (await this.pixKey.renewalAllowed(tenantId, context.planSlug, now)),
    };
  }

  @OnEvent(PLAN_PAYMENT_CONFIRMED)
  async onPlanPaymentConfirmed(
    event: PlanPaymentConfirmedEvent,
  ): Promise<void> {
    try {
      // The confirmation may still be committing: look again a little later before giving up.
      for (const wait of RECEIPT_WAITS_MS) {
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        const sent = await runWithTenant(event.tenantId, () =>
          this.sendReceipt(event.tenantId, event.paymentId),
        );
        if (sent !== 'not-paid') return;
      }
    } catch (error) {
      this.logger.warn({
        event: 'payment_receipt_failed',
        tenantId: event.tenantId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * The receipt of a Pix payment of the plan, once per payment. `force` (Admin → "Reenviar
   * recibo") sends it again even when it already went.
   */
  async sendReceipt(
    tenantId: string,
    paymentId: string,
    options: { force?: boolean } = {},
  ): Promise<'sent' | 'skipped' | 'not-paid'> {
    return (await this.receipt(tenantId, paymentId, options)).result;
  }

  /** Like sendReceipt, saying why nothing went and to whom it went. */
  async receipt(
    tenantId: string,
    paymentId: string,
    options: { force?: boolean } = {},
  ): Promise<{
    result: 'sent' | 'skipped' | 'not-paid';
    reason?:
      | 'not-found'
      | 'not-plan'
      | 'card'
      | 'no-period'
      | 'no-recipient'
      | 'already-sent';
    to?: string[];
  }> {
    const intent = await this.intents.findById(tenantId, paymentId);
    if (!intent) return { result: 'skipped', reason: 'not-found' };
    if (intent.kind !== 'plan')
      return { result: 'skipped', reason: 'not-plan' };
    if (intent.status !== 'paid') return { result: 'not-paid' };
    if (intent.provider === 'stripe')
      return { result: 'skipped', reason: 'card' };
    if (!intent.planSlug) return { result: 'skipped', reason: 'not-plan' };
    const billing = await this.billing.billing(tenantId);
    if (!billing?.paidUntil) return { result: 'skipped', reason: 'no-period' };
    const recipients = await this.to(tenantId, billing.billingEmail);
    if (recipients.length === 0)
      return { result: 'skipped', reason: 'no-recipient' };
    if (options.force)
      await this.ledger.release(tenantId, 'payment-receipt', intent.id);
    if (!(await this.ledger.claim(tenantId, 'payment-receipt', intent.id)))
      return { result: 'skipped', reason: 'already-sent' };
    try {
      const plan = await this.billing.plan(intent.planSlug);
      const cycle = intent.cycle ?? 'monthly';
      const paidAt = intent.paidAt ?? new Date();
      const invoice: RenewalInvoice = {
        number: `REC-${brtDay(paidAt).replace(/-/g, '')}-${intent.id.replace(/-/g, '').slice(0, 6).toUpperCase()}`,
        issuerName: this.issuer(),
        customerName: await this.customerName(tenantId, recipients[0]),
        customerEmail: recipients[0],
        planName: plan?.name ?? intent.planSlug,
        cycle,
        periodStart: addUtcMonths(
          billing.paidUntil,
          cycle === 'annual' ? -12 : -1,
        ),
        periodEnd: billing.paidUntil,
        amountCents: intent.amountCents,
        dueDate: paidAt,
        method: intent.provider === 'pix_key' ? 'pix_key' : 'manual',
        pixCode: null,
        payUrl: this.billingUrl(),
        graceDays: 0,
        paidAt,
      };
      const pdf = await renderRenewalInvoicePdf(invoice);
      const message = paymentReceiptEmail({
        planName: invoice.planName,
        amount: formatBrl(invoice.amountCents),
        paidAt: formatBrtDate(paidAt),
        paidUntil: formatBrtDate(billing.paidUntil),
        number: invoice.number,
        billingUrl: invoice.payUrl,
      });
      await this.deliver(recipients, message, invoice.number, pdf, 'recibo');
      return { result: 'sent', to: recipients };
    } catch (error) {
      await this.ledger.release(tenantId, 'payment-receipt', intent.id);
      throw error;
    }
  }

  /** Null when there is no paid plan to renew (free, granted, self-hosted, not subscribed). */
  async context(tenantId: string, now: Date): Promise<RenewalContext | null> {
    const { plan, billing } = await this.billing.current(tenantId, now);
    if (
      !billing?.paidUntil ||
      plan.slug === 'free' ||
      plan.slug === 'self-hosted'
    )
      return null;
    if (!['active', 'past_due'].includes(billing.stripeStatus ?? ''))
      return null;
    if (
      hasComplimentaryAccess(
        billing.complimentarySince,
        billing.complimentaryUntil,
        now,
      )
    )
      return null;
    const lastPaid = (await this.intents.listPaid(tenantId, 20)).find(
      (intent) => intent.kind === 'plan' && intent.planSlug === plan.slug,
    );
    const method = await this.method(tenantId, billing.stripeSubscriptionId);
    const cycle: BillingCycle =
      method === 'card' ? 'monthly' : (lastPaid?.cycle ?? 'monthly');
    const slug = plan.slug;
    const recipients = await this.to(tenantId, billing.billingEmail);
    return {
      planSlug: slug,
      planName: plan.name,
      cycle,
      paidUntil: billing.paidUntil,
      method,
      amountCents: this.price(
        slug,
        cycle,
        lastPaid,
        priceLockFor(billing, plan.slug, slug),
      ),
      recipients,
      customerName: recipients[0]
        ? await this.customerName(tenantId, recipients[0])
        : '',
    };
  }

  private async method(
    tenantId: string,
    stripeSubscriptionId: string | null,
  ): Promise<RenewalMethod> {
    if (stripeSubscriptionId) return 'card';
    if ((await this.intents.findLiveSubscriptions(tenantId)).length > 0)
      return 'pix_auto';
    return this.pixKey.enabled() ? 'pix_key' : 'manual';
  }

  private price(
    slug: PlanSlug,
    cycle: BillingCycle,
    lastPaid: PaymentIntent | undefined,
    lock: PriceLock | null,
  ): number {
    try {
      return this.pricing.calculateQuote(slug, cycle, lock).chargeTotalCents;
    } catch {
      return lastPaid?.amountCents ?? 0;
    }
  }

  private async invoice(
    tenantId: string,
    context: RenewalContext,
    now: Date,
    options: { createPix: boolean },
  ): Promise<RenewalInvoice> {
    const dueDay = brtDay(context.paidUntil);
    const graceDays = this.settings.renewalNoticeConfig().graceDays;
    let method = context.method;
    let amountCents = context.amountCents;
    let pixCode: string | null = null;
    if (method === 'pix_key') {
      const key = `renewal:${dueDay}`;
      try {
        const checkout = options.createPix
          ? await this.pixKey.start(
              tenantId,
              {
                kind: 'plan',
                planSlug: context.planSlug,
                cycle: context.cycle,
              },
              key,
              now,
              {
                expiresAt: new Date(
                  context.paidUntil.getTime() + Math.max(1, graceDays) * DAY_MS,
                ),
              },
            )
          : (await this.intents.findByKey(tenantId, key))?.checkout;
        if (checkout?.brCode) {
          pixCode = checkout.brCode;
          amountCents = checkout.amountCents ?? amountCents;
        }
      } catch (error) {
        // The key switched off or another purchase on the same key: pay on the billing page.
        this.logger.warn({
          event: 'renewal_pix_unavailable',
          tenantId,
          error: error instanceof Error ? error.message : String(error),
        });
        method = 'manual';
      }
    }
    return {
      number: invoiceNumber(dueDay, tenantId),
      issuerName: this.issuer(),
      customerName: context.customerName,
      customerEmail: context.recipients[0] ?? '',
      planName: context.planName,
      cycle: context.cycle,
      periodStart: context.paidUntil,
      periodEnd: addUtcMonths(
        context.paidUntil,
        context.cycle === 'annual' ? 12 : 1,
      ),
      amountCents,
      dueDate: context.paidUntil,
      method,
      pixCode,
      payUrl: this.billingUrl(),
      graceDays,
      paidAt: null,
    };
  }

  /** The billing e-mail the workspace chose, otherwise its admin and billing members. */
  private async to(
    tenantId: string,
    billingEmail: string | null,
  ): Promise<string[]> {
    const chosen = billingEmail?.trim().toLowerCase();
    if (chosen) return [chosen];
    return this.recipients.emailsFor(tenantId);
  }

  private async customerName(
    tenantId: string,
    fallback: string,
  ): Promise<string> {
    const owner = (await this.recipients.ownerUsersFor(tenantId))[0];
    return owner?.name?.trim() || fallback;
  }

  private async deliver(
    to: string[],
    message: RenderedEmail,
    number: string,
    pdf: Buffer,
    label: 'fatura' | 'recibo',
  ): Promise<void> {
    const attachments = [
      {
        filename: `${label}-${number}.pdf`,
        contentBase64: pdf.toString('base64'),
        contentType: 'application/pdf',
      },
    ];
    for (const address of to)
      await this.email.enqueueNotice(address, { ...message, attachments });
  }

  /** Printed on the PDF: the name saved in Admin → Cobrança, never a fixed brand. */
  private issuer(): string {
    return this.settings.savedDisplayName()?.trim() || 'Assinatura';
  }

  /** The billing page, where the plan is paid. */
  billingUrl(): string {
    const base = (this.config.get<string>('APP_URL') ?? DEFAULT_APP_URL)
      .replace(/\/+$/, '')
      .replace(/\/app$/, '');
    return `${base}/app/billing`;
  }
}
