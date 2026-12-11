import { Injectable, Optional } from '@nestjs/common';
import { CouponService } from '@/modules/coupons/application/coupon.service';
import type { PaymentIntent } from '../domain/payment-intent';
import { BillingRepository } from '../domain/billing.repository';
import { addUtcMonths } from '../domain/billing-policy';
import { CreditsService } from '@/modules/credits/application/credits.service';
import { ApplicationEventBus } from '@/shared/events/application-event-bus';
import { accountNotice } from '@/shared/events/account-notice.events';
import { planPaymentConfirmed } from '../domain/plan-payment-confirmed.event';
import { saleConfirmed } from '../domain/sale-confirmed.event';
import { catalogPlan } from '@/modules/plans/domain/plan-catalog';
import type { BillingCycle } from '@/modules/plans/domain/plan';
import {
  AccountAuditRecorder,
  SYSTEM_ACTOR,
} from '@/modules/account-audit/domain/account-audit';

/** Delivers what a confirmed payment bought, whichever provider took the money. */
@Injectable()
export class PaymentFulfillmentService {
  constructor(
    private readonly credits: CreditsService,
    private readonly billing: BillingRepository,
    private readonly eventBus: ApplicationEventBus,
    private readonly audit: AccountAuditRecorder,
    @Optional() private readonly coupons?: CouponService,
  ) {}

  async apply(intent: PaymentIntent): Promise<void> {
    if (intent.kind === 'avulso') {
      const granted = await this.credits.grantAvulso(
        intent.tenantId,
        intent.units!,
        `${intent.provider}:${intent.providerRef}`,
      );
      // A redelivered webhook grants nothing, so it never e-mails twice.
      if (granted.creditsGranted > 0)
        this.eventBus.publishBestEffort(
          accountNotice(intent.tenantId, {
            kind: 'credits-added',
            units: granted.creditsGranted,
          }),
        );
      if (granted.creditsGranted > 0) {
        await this.confirmed(intent);
        this.eventBus.publishBestEffort(
          saleConfirmed(intent.tenantId, intent.id),
        );
      }
      return;
    }
    // Paying the same plan before it ends adds the next period (an early renewal loses nothing).
    await this.activatePlan(intent.tenantId, intent.planSlug!, intent.cycle!, {
      extend: true,
    });
    if (intent.couponId && this.coupons)
      await this.coupons.redeem({
        couponId: intent.couponId,
        tenantId: intent.tenantId,
        paymentIntentId: intent.id,
        discountCents: intent.discountCents ?? 0,
      });
    await this.confirmed(intent);
    this.eventBus.publishBestEffort(saleConfirmed(intent.tenantId, intent.id));
    // Pix payments get our receipt with the PDF; the card processor sends its own.
    if (intent.provider !== 'stripe')
      this.eventBus.publishBestEffort(
        planPaymentConfirmed(intent.tenantId, intent.id),
      );
  }

  /** Only the confirmation is audited here; the charge itself is audited when it is created. */
  private confirmed(intent: PaymentIntent): Promise<void> {
    return this.audit.record({
      tenantId: intent.tenantId,
      action: 'billing.payment_confirmed',
      actor: SYSTEM_ACTOR,
      target: { type: 'payment', id: intent.id },
      metadata: {
        provider: intent.provider,
        method: intent.provider === 'stripe' ? 'card' : 'pix',
        kind: intent.kind,
        units: intent.units,
        amount_cents: intent.amountCents,
      },
    });
  }

  /**
   * `extend`: a renewal paid ahead adds the period after the one still running, so paying a few
   * days early loses nothing.
   */
  async activatePlan(
    tenantId: string,
    planSlug: string,
    cycle: BillingCycle,
    options: { extend?: boolean } = {},
  ): Promise<void> {
    const plan = await this.billing.plan(planSlug);
    if (!plan) throw new Error(`Unknown plan ${planSlug}`);
    const now = new Date();
    let from: string | null = null;
    await this.billing.locked(tenantId, async () => {
      const state = await this.billing.current(tenantId);
      from = state.plan.slug;
      const running = options.extend ? state.billing?.paidUntil : null;
      const base =
        from === plan.slug && running && running.getTime() > now.getTime()
          ? running
          : now;
      await this.billing.setPlan(tenantId, plan.id);
      // A new plan is bought at today's catalog price and keeps it; a renewal keeps the old one.
      const keepLock =
        from === plan.slug &&
        (state.billing?.lockedMonthlyCents ?? null) !== null;
      const catalog = catalogPlan(plan.slug);
      await this.billing.saveBilling(tenantId, {
        ...(keepLock || !catalog
          ? {}
          : {
              lockedMonthlyCents: catalog.monthlyPriceCents,
              lockedAnnualMonthlyCents: catalog.annualMonthlyCents,
            }),
        // Entitlement now comes from this payment; a stale Stripe subscription must not overwrite it.
        stripeSubscriptionId: null,
        stripeStatus: 'active',
        paidUntil: addUtcMonths(base, cycle === 'annual' ? 12 : 1),
        currentPeriodStart: now,
        currentPeriodEnd: addUtcMonths(now, 1),
        pendingPlanSlug: null,
        cancelAtPeriodEnd: false,
      });
    });
    if (from !== plan.slug)
      await this.audit.record({
        tenantId,
        action: 'billing.plan_changed',
        target: { type: 'plan', id: plan.slug, label: plan.slug },
        metadata: { from, to: plan.slug },
      });
  }
}
