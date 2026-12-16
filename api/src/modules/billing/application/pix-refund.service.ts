import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { WooviClient } from '@/infra/external/woovi/woovi.client';
import { CreditsService } from '@/modules/credits/application/credits.service';
import {
  AccountAuditRecorder,
  SYSTEM_ACTOR,
} from '@/modules/account-audit/domain/account-audit';
import { BillingRepository } from '../domain/billing.repository';
import {
  PaymentIntentStore,
  type PaymentIntent,
  type PaymentProvider,
} from '../domain/payment-intent';
import { EfiClientProvider } from './efi-client.provider';
import { WooviPaymentsService } from './woovi-payments.service';

export interface PixRefundOptions {
  /** Plan payments only: the account goes back to the free plan now (and Pix Automático stops). */
  endPlan: boolean;
}

export interface PixRefundResult {
  paymentId: string;
  provider: PaymentProvider;
  amountCents: number;
  /**
   * `processing`: the provider accepted it and the money is on its way; `done`: already returned;
   * `manual`: a static Pix (`pix_key`), returned by the admin in the bank.
   */
  refund: 'processing' | 'done' | 'manual';
  unitsRevoked: number;
  unitsUnrecovered: number;
  planEnded: boolean;
  /** False when the Pix Automático contract could not be cancelled and must be cancelled by hand. */
  contractCancelled: boolean | null;
}

const REFUNDABLE: PaymentProvider[] = ['efi', 'woovi', 'pix_key'];

/** Our refund id at the provider: one per payment, so asking twice never returns the money twice. */
export const refundIdOf = (intent: Pick<PaymentIntent, 'id'>) =>
  intent.id.replace(/-/g, '');

/**
 * Returns a whole Pix payment to the buyer (Admin → Contas → Pagamentos) and takes back what it
 * bought: the notes still unused, and the plan when the admin asks. Run as the platform admin on
 * the tenant. Card payments are refunded in Stripe, whose notice already does the rest.
 */
@Injectable()
export class PixRefundService {
  private readonly logger = new Logger(PixRefundService.name);

  constructor(
    private readonly intents: PaymentIntentStore,
    private readonly billing: BillingRepository,
    private readonly credits: CreditsService,
    private readonly efi: EfiClientProvider,
    private readonly woovi: WooviClient,
    private readonly wooviPayments: WooviPaymentsService,
    private readonly audit: AccountAuditRecorder,
  ) {}

  async refund(
    tenantId: string,
    paymentId: string,
    options: PixRefundOptions,
  ): Promise<PixRefundResult> {
    const found = await this.intents.findById(tenantId, paymentId);
    if (!found)
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Payment not found',
      });
    if (found.provider === 'stripe')
      throw new UnprocessableEntityException({
        code: 'REFUND_IN_STRIPE',
        message:
          'Card payments are refunded in Stripe; its notice adjusts the account.',
      });
    if (!REFUNDABLE.includes(found.provider))
      throw new UnprocessableEntityException({
        code: 'PAYMENT_NOT_REFUNDABLE',
        message: 'This payment cannot be refunded here.',
      });

    const settled = await this.billing.locked(tenantId, async () => {
      // Read again under the lock: two clicks must not refund twice.
      const intent = await this.intents.findById(tenantId, paymentId);
      if (!intent || intent.status !== 'paid')
        throw new ConflictException({
          code: 'PAYMENT_NOT_REFUNDABLE',
          message:
            intent?.status === 'refunded'
              ? 'The payment was already refunded.'
              : 'Only a paid payment can be refunded.',
        });
      const refund = await this.returnMoney(intent);
      await this.intents.setStatus(intent.id, 'refunded', ['paid']);
      const taken =
        intent.kind === 'avulso'
          ? await this.credits.revokeAvulso(
              tenantId,
              `${intent.provider}:${intent.providerRef}`,
              {
                reason: 'refund',
                refundedCents: intent.amountCents,
                paidCents: intent.amountCents,
              },
            )
          : null;
      const planEnded =
        intent.kind === 'plan' && options.endPlan
          ? await this.endPlan(tenantId)
          : null;
      return { intent, refund, taken, planEnded };
    });

    const { intent, refund, taken, planEnded } = settled;
    let contractCancelled: boolean | null = null;
    if (planEnded && intent.provider === 'woovi' && intent.cycle === 'monthly')
      contractCancelled = await this.stopPixAutomatico(tenantId);

    await this.audit.record({
      tenantId,
      action: 'billing.payment_reversed',
      actor: SYSTEM_ACTOR,
      target: { type: 'payment', id: intent.id },
      metadata: {
        provider: intent.provider,
        reason: 'refund',
        kind: intent.kind,
        amount_cents: intent.amountCents,
        units_revoked: taken?.revoked ?? 0,
        units_unrecovered: taken?.unrecovered ?? 0,
        plan_ended: planEnded !== null,
      },
    });
    if (planEnded)
      await this.audit.record({
        tenantId,
        action: 'billing.plan_changed',
        actor: SYSTEM_ACTOR,
        target: { type: 'plan', id: 'free', label: 'free' },
        metadata: { from: planEnded.from, to: 'free' },
      });

    return {
      paymentId: intent.id,
      provider: intent.provider,
      amountCents: intent.amountCents,
      refund,
      unitsRevoked: taken?.revoked ?? 0,
      unitsUnrecovered: taken?.unrecovered ?? 0,
      planEnded: planEnded !== null,
      contractCancelled,
    };
  }

  private async returnMoney(
    intent: PaymentIntent,
  ): Promise<PixRefundResult['refund']> {
    if (intent.provider === 'pix_key') return 'manual';
    const answer =
      intent.provider === 'efi'
        ? await this.efi
            .client()
            .refund(intent.providerRef, refundIdOf(intent), intent.amountCents)
        : await this.woovi.refundCharge({
            chargeId: intent.providerRef,
            correlationID: `refund-${intent.id}`,
            valueCents: intent.amountCents,
            comment: 'Devolução do pagamento',
          });
    if (answer.status === 'rejected')
      throw new BadGatewayException({
        code: 'PIX_REFUND_REJECTED',
        message: `${intent.provider === 'efi' ? 'Efí' : 'Woovi'} did not return the payment.`,
      });
    return answer.status;
  }

  private async endPlan(tenantId: string): Promise<{ from: string } | null> {
    const { plan } = await this.billing.current(tenantId);
    const free = await this.billing.plan('free');
    if (!free) throw new Error('Free plan not found');
    if (plan.slug === free.slug) return null;
    await this.billing.setPlan(tenantId, free.id);
    await this.billing.saveBilling(tenantId, {
      stripeStatus: null,
      paidUntil: null,
      currentPeriodEnd: new Date(),
      pendingPlanSlug: null,
      cancelAtPeriodEnd: false,
    });
    return { from: plan.slug };
  }

  private async stopPixAutomatico(tenantId: string): Promise<boolean> {
    try {
      await this.wooviPayments.cancelPixSubscription(tenantId);
      return true;
    } catch (error) {
      if (error instanceof NotFoundException) return true;
      this.logger.warn({
        event: 'pix_refund_contract_not_cancelled',
        tenantId,
        reason: error instanceof Error ? error.message : 'unknown',
      });
      return false;
    }
  }
}
