import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApplicationEventBus } from '@/shared/events/application-event-bus';
import { accountNotice } from '@/shared/events/account-notice.events';
import {
  AVULSO_UNIT_CENTS,
  assertAvulsoUnits,
} from '@/modules/credits/domain/avulso';
import { PricingService } from '@/modules/plans/application/pricing.service';
import type { BillingCycle, PlanSlug } from '@/modules/plans/domain/plan';
import { couponDiscount, type Coupon } from '@/modules/coupons/domain/coupon';
import { newEfiTxid } from '@/infra/external/efi/efi-pix.client';
import {
  PaymentIntentStore,
  type PaymentIntent,
  type PixCheckout,
} from '../domain/payment-intent';
import { BillingRepository } from '../domain/billing.repository';
import { currentPriceLock } from '../domain/price-lock';
import { assertReplayMatches, type ExpectedPurchase } from './checkout-replay';
import { PaymentFulfillmentService } from './payment-fulfillment.service';
import { EfiClientProvider } from './efi-client.provider';

const CHARGE_TTL_SECONDS = 24 * 60 * 60;

/** One notification from Efí (`POST <webhookUrl>/pix`): only the txid is trusted, then checked. */
export interface EfiNotification {
  pix?: Array<{ txid?: string; endToEndId?: string; valor?: string }>;
}

export interface EfiBuyer {
  name?: string;
  taxID?: string;
}

/**
 * The "Pix" checkout method on the platform's Efí account: one charge per purchase of notes or of
 * the annual plan. Efí has no Pix Automático here, so the monthly plan on Pix stays with Woovi.
 * A payment counts only after Efí itself says the charge is CONCLUIDA for the right value.
 */
@Injectable()
export class EfiPaymentsService {
  private readonly logger = new Logger(EfiPaymentsService.name);

  constructor(
    private readonly efi: EfiClientProvider,
    private readonly intents: PaymentIntentStore,
    private readonly fulfillment: PaymentFulfillmentService,
    private readonly pricing: PricingService,
    private readonly billing: BillingRepository,
    @Optional() private readonly eventBus?: ApplicationEventBus,
  ) {}

  enabled(): boolean {
    return this.efi.config().ready;
  }

  async startAvulso(
    tenantId: string,
    units: number,
    idempotencyKey: string,
    buyer?: EfiBuyer,
  ): Promise<PixCheckout> {
    try {
      assertAvulsoUnits(units);
    } catch (error) {
      throw new BadRequestException({
        code: 'CHECKOUT_INVALID',
        message: (error as Error).message,
      });
    }
    const replay = await this.replay(tenantId, idempotencyKey, {
      kind: 'avulso',
      planSlug: null,
      cycle: null,
      units,
    });
    if (replay) return replay;
    const amountCents = units * AVULSO_UNIT_CENTS;
    return this.charge(
      {
        tenantId,
        kind: 'avulso',
        planSlug: null,
        cycle: null,
        units,
        amountCents,
        idempotencyKey,
      },
      `${units} notas avulsas`,
      buyer,
    );
  }

  async startPlan(
    tenantId: string,
    planSlug: PlanSlug,
    cycle: BillingCycle,
    idempotencyKey: string,
    coupon?: Coupon,
    buyer?: EfiBuyer,
  ): Promise<PixCheckout> {
    if (cycle !== 'annual')
      throw new UnprocessableEntityException({
        code: 'PIX_MONTHLY_UNAVAILABLE',
        message:
          'The monthly plan cannot be paid by Pix here. Choose the annual plan or another method.',
      });
    const quote = this.pricing.calculateQuote(
      planSlug,
      cycle,
      await currentPriceLock(this.billing, tenantId, planSlug),
    );
    const replay = await this.replay(tenantId, idempotencyKey, {
      kind: 'plan',
      planSlug,
      cycle,
      units: null,
    });
    if (replay) return replay;
    const discountCents = coupon
      ? couponDiscount(coupon, quote.chargeTotalCents)
      : 0;
    return this.charge(
      {
        tenantId,
        kind: 'plan',
        planSlug,
        cycle,
        units: null,
        amountCents: quote.chargeTotalCents - discountCents,
        couponId: coupon?.id ?? null,
        discountCents: discountCents || null,
        idempotencyKey,
      },
      `${quote.name} (anual)`,
      buyer,
    );
  }

  /** Efí's notification: each txid is looked up and confirmed with Efí before anything is paid. */
  async handleNotification(payload: EfiNotification): Promise<void> {
    const txids = new Set(
      (payload.pix ?? [])
        .map((p) => p.txid)
        .filter((t): t is string => typeof t === 'string' && t.length > 0),
    );
    for (const txid of txids) {
      const intent = await this.intents.findByRef('efi', txid);
      if (intent) await this.reconcile(intent);
    }
  }

  /**
   * Asks Efí how the charge stands and applies it: paid (right value) is delivered once, a different
   * value is flagged, a charge removed or past its time expires. Safe to repeat.
   */
  async reconcile(intent: PaymentIntent): Promise<void> {
    if (intent.provider !== 'efi') return;
    if (!['pending', 'expired', 'mismatch'].includes(intent.status)) return;
    const state = await this.efi.client().getCharge(intent.providerRef);
    if (state.status === 'CONCLUIDA' || state.paidCents > 0) {
      if (state.paidCents !== intent.amountCents) {
        this.logger.warn({
          event: 'efi_amount_mismatch',
          ref: intent.providerRef,
          expected: intent.amountCents,
          paid: state.paidCents,
        });
        if (intent.status !== 'mismatch') {
          await this.intents.setStatus(intent.id, 'mismatch', [
            'pending',
            'expired',
          ]);
          this.announce(intent.tenantId, 'payment-mismatch');
        }
        return;
      }
      await this.billing.locked(intent.tenantId, async () => {
        if (
          !(await this.intents.markPaid(intent.id, state.paidAt ?? new Date()))
        )
          return;
        await this.fulfillment.apply(intent);
      });
      return;
    }
    const removed =
      state.status === 'REMOVIDA_PELO_USUARIO_RECEBEDOR' ||
      state.status === 'REMOVIDA_PELO_PSP';
    const late = intent.expiresAt !== null && intent.expiresAt < new Date();
    if ((removed || late) && intent.status === 'pending') {
      await this.intents.setStatus(intent.id, 'expired', ['pending']);
      this.announce(intent.tenantId, 'pix-expired');
    }
  }

  /** The waiting screen polls this: a pending Efí payment is checked with Efí (the webhook may lag). */
  async refreshPending(tenantId: string, id: string): Promise<void> {
    const intent = await this.intents.findById(tenantId, id);
    if (!intent || intent.provider !== 'efi' || intent.status !== 'pending')
      return;
    try {
      await this.reconcile(intent);
    } catch (error) {
      // Only a shortcut: the webhook still settles it.
      this.logger.warn({
        event: 'efi_refresh_failed',
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  private async charge(
    base: Omit<
      PaymentIntent,
      | 'id'
      | 'provider'
      | 'providerRef'
      | 'status'
      | 'expiresAt'
      | 'paidAt'
      | 'checkout'
      | 'createdAt'
    >,
    description: string,
    buyer?: EfiBuyer,
  ): Promise<PixCheckout> {
    const config = this.efi.config();
    const client = this.efi.client();
    const txid = newEfiTxid();
    const taxId = (buyer?.taxID ?? '').replace(/\D/g, '');
    const charge = await client.createCharge({
      txid,
      amountCents: base.amountCents,
      expiresInSeconds: CHARGE_TTL_SECONDS,
      pixKey: config.pixKey,
      description,
      ...(buyer?.name?.trim() && (taxId.length === 11 || taxId.length === 14)
        ? { payer: { name: buyer.name.trim(), taxId } }
        : {}),
    });
    const expiresAt = new Date(Date.now() + CHARGE_TTL_SECONDS * 1000);
    const checkout: PixCheckout = {
      method: 'pix',
      brCode: charge.brCode,
      qrCodeImage: charge.qrCodeImage,
      paymentLinkUrl: charge.paymentLinkUrl ?? '',
      expiresAt: expiresAt.toISOString(),
      txid: charge.txid,
    };
    const id = randomUUID();
    await this.intents.insert({
      ...base,
      id,
      provider: 'efi',
      providerRef: charge.txid,
      status: 'pending',
      expiresAt,
      paidAt: null,
      checkout,
      createdAt: new Date(),
    });
    return { ...checkout, paymentId: id };
  }

  private async replay(
    tenantId: string,
    key: string,
    expected: Omit<ExpectedPurchase, 'provider'>,
  ) {
    const intent = await this.intents.findByKey(tenantId, key);
    if (!intent) return null;
    assertReplayMatches(intent, { provider: 'efi', ...expected });
    return intent.checkout && { ...intent.checkout, paymentId: intent.id };
  }

  private announce(
    tenantId: string,
    kind: 'pix-expired' | 'payment-mismatch',
  ): void {
    this.eventBus?.publishBestEffort(accountNotice(tenantId, { kind }));
  }
}
