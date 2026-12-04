import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PaymentSettingsService } from '@/modules/payment-settings/application/payment-settings.service';
import {
  AVULSO_UNIT_CENTS,
  assertAvulsoUnits,
} from '@/modules/credits/domain/avulso';
import { PricingService } from '@/modules/plans/application/pricing.service';
import type { BillingCycle, PlanSlug } from '@/modules/plans/domain/plan';
import { couponDiscount, type Coupon } from '@/modules/coupons/domain/coupon';
import {
  PaymentIntentStore,
  type PaymentIntent,
  type PixCheckout,
} from '../domain/payment-intent';
import { BillingRepository } from '../domain/billing.repository';
import { currentPriceLock } from '../domain/price-lock';
import { hasComplimentaryAccess } from '../domain/billing-policy';
import { buildStaticBrCode, newPixTxid } from '../domain/pix-br-code';
import {
  matchStatement,
  parseBankStatement,
  StatementFormatError,
  type StatementCredit,
} from '../domain/bank-statement';
import { assertReplayMatches } from './checkout-replay';
import { PaymentFulfillmentService } from './payment-fulfillment.service';

const DAY_MS = 86_400_000;
/** How long the static QR is offered; the admin can still confirm a payment that came later. */
export const PIX_KEY_TTL_DAYS = 3;
/** A plan paid by static Pix can be renewed this many days before it ends. */
export const PIX_KEY_RENEWAL_DAYS = 7;
/** Up to this many cents come off the price, so each waiting payment has its own amount. */
const MAX_IDENTIFYING_CENTS = 99;
const REVIEW_DAYS = 45;
const REVIEW_LIMIT = 500;

export type PixKeyPurchase =
  | { kind: 'avulso'; units: number }
  | {
      kind: 'plan';
      planSlug: PlanSlug;
      cycle: BillingCycle;
      /** Already checked by the caller (CouponService). */
      coupon?: Coupon;
    };

export interface StatementReview {
  credits: number;
  matches: Array<
    | {
        paymentId: string;
        status: 'matched';
        byTxid: boolean;
        credit: StatementCredit;
      }
    | { paymentId: string; status: 'ambiguous'; credits: StatementCredit[] }
  >;
}

const isDuplicate = (error: unknown) =>
  (error as { code?: string } | null)?.code === '23505';

/**
 * Pix on the platform admin's own key (Nubank or any bank without a Pix API). The customer gets a
 * static QR with the amount and an identifier; nothing confirms it automatically, so the admin
 * confirms it by hand or by importing the bank statement, and only then is the purchase delivered.
 */
@Injectable()
export class PixKeyPaymentsService {
  private readonly logger = new Logger(PixKeyPaymentsService.name);

  constructor(
    private readonly intents: PaymentIntentStore,
    private readonly fulfillment: PaymentFulfillmentService,
    private readonly pricing: PricingService,
    private readonly billing: BillingRepository,
    private readonly settings: PaymentSettingsService,
  ) {}

  enabled(): boolean {
    return this.settings.pixKeyConfig().ready;
  }

  /**
   * A plan paid one charge at a time (static Pix, an annual Pix or card payment) can be paid again in
   * its last days, or inside the grace, to keep it going. Never on top of an automatic charge (card
   * subscription or Pix Automático) or a complimentary plan. The window is 7 days, or the first
   * renewal notice when the admin set it earlier.
   */
  async renewalAllowed(
    tenantId: string,
    planSlug: string,
    now = new Date(),
  ): Promise<boolean> {
    const { plan, billing } = await this.billing.current(tenantId, now);
    if (!billing || plan.slug !== planSlug) return false;
    if (billing.stripeSubscriptionId) return false;
    if (
      hasComplimentaryAccess(
        billing.complimentarySince,
        billing.complimentaryUntil,
        now,
      )
    )
      return false;
    if (!billing.paidUntil) return false;
    const window = Math.max(
      PIX_KEY_RENEWAL_DAYS,
      this.settings.renewalNoticeConfig().days[0] ?? 0,
    );
    if (billing.paidUntil.getTime() - now.getTime() > window * DAY_MS)
      return false;
    const contracts = await this.intents.findLiveSubscriptions(tenantId);
    return contracts.length === 0;
  }

  async start(
    tenantId: string,
    purchase: PixKeyPurchase,
    idempotencyKey: string,
    now = new Date(),
    options: { expiresAt?: Date } = {},
  ): Promise<PixCheckout> {
    const config = this.settings.pixKeyConfig();
    if (!config.ready)
      throw new ServiceUnavailableException({
        code: 'PIX_KEY_UNAVAILABLE',
        message: 'Pix to the account key is not enabled',
      });
    if (purchase.kind === 'avulso')
      try {
        assertAvulsoUnits(purchase.units);
      } catch (error) {
        throw new BadRequestException({
          code: 'CHECKOUT_INVALID',
          message: (error as Error).message,
        });
      }
    const shape = {
      kind: purchase.kind,
      planSlug: purchase.kind === 'plan' ? purchase.planSlug : null,
      cycle: purchase.kind === 'plan' ? purchase.cycle : null,
      units: purchase.kind === 'avulso' ? purchase.units : null,
    };
    const coupon = purchase.kind === 'plan' ? purchase.coupon : undefined;
    const previous = await this.intents.findByKey(tenantId, idempotencyKey);
    if (previous) {
      assertReplayMatches(previous, { provider: 'pix_key', ...shape });
      return { ...previous.checkout!, paymentId: previous.id };
    }
    const waiting = await this.intents.listByProvider(
      'pix_key',
      ['pending'],
      new Date(now.getTime() - REVIEW_DAYS * DAY_MS),
      REVIEW_LIMIT,
    );
    // The same purchase still waiting: show the same QR instead of a second one.
    const same = waiting.find(
      (w) =>
        w.tenantId === tenantId &&
        w.kind === shape.kind &&
        w.planSlug === shape.planSlug &&
        w.cycle === shape.cycle &&
        w.units === shape.units &&
        (w.couponId ?? null) === (coupon?.id ?? null) &&
        w.expiresAt !== null &&
        w.expiresAt.getTime() > now.getTime(),
    );
    if (same) return { ...same.checkout!, paymentId: same.id };

    const price =
      purchase.kind === 'avulso'
        ? purchase.units * AVULSO_UNIT_CENTS
        : this.pricing.calculateQuote(
            purchase.planSlug,
            purchase.cycle,
            await currentPriceLock(this.billing, tenantId, purchase.planSlug),
          ).chargeTotalCents;
    const discountCents = coupon ? couponDiscount(coupon, price) : 0;
    const base = price - discountCents;
    const taken = new Set(waiting.map((w) => w.amountCents));
    let amountCents = base;
    for (let cents = 1; cents <= MAX_IDENTIFYING_CENTS; cents++)
      if (base - cents > 0 && !taken.has(base - cents)) {
        amountCents = base - cents;
        break;
      }
    // A renewal invoice keeps its QR until the grace ends; a purchase on the screen, 3 days.
    const expiresAt =
      options.expiresAt ?? new Date(now.getTime() + PIX_KEY_TTL_DAYS * DAY_MS);

    for (let attempt = 0; ; attempt++) {
      const txid = newPixTxid();
      const checkout: PixCheckout = {
        method: 'pix',
        brCode: buildStaticBrCode({
          key: config.key,
          name: config.name,
          city: config.city,
          amountCents,
          txid,
        }),
        qrCodeImage: null,
        paymentLinkUrl: '',
        expiresAt: expiresAt.toISOString(),
        static: true,
        txid,
        amountCents,
      };
      const id = randomUUID();
      try {
        await this.intents.insert({
          id,
          tenantId,
          ...shape,
          amountCents,
          couponId: coupon?.id ?? null,
          discountCents: discountCents || null,
          provider: 'pix_key',
          providerRef: txid,
          idempotencyKey,
          status: 'pending',
          expiresAt,
          paidAt: null,
          checkout,
          createdAt: now,
        });
      } catch (error) {
        // A txid collision (32^12) or a concurrent retry with the same key.
        if (!isDuplicate(error) || attempt >= 2) throw error;
        const raced = await this.intents.findByKey(tenantId, idempotencyKey);
        if (raced) return { ...raced.checkout!, paymentId: raced.id };
        continue;
      }
      return { ...checkout, paymentId: id };
    }
  }

  /** Confirmed by the platform admin: marks it paid and delivers the plan or the notes, together. */
  async confirm(
    id: string,
    statementRef: string | null,
    now = new Date(),
  ): Promise<PaymentIntent> {
    const intent = await this.intents.findAnyById(id);
    if (!intent || intent.provider !== 'pix_key')
      throw new NotFoundException({
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment not found',
      });
    if (intent.status !== 'pending' && intent.status !== 'expired')
      throw new ConflictException({
        code: 'PAYMENT_NOT_PENDING',
        message: 'This payment is not waiting for confirmation',
      });
    if (statementRef && (await this.usedRefs(now)).has(statementRef))
      throw new ConflictException({
        code: 'STATEMENT_ENTRY_USED',
        message: 'This statement entry already confirmed another payment',
      });
    let confirmed = false;
    await this.billing.locked(intent.tenantId, async () => {
      confirmed = await this.intents.markPaid(intent.id, now, {
        ...intent.checkout!,
        statementRef,
      });
      if (confirmed) await this.fulfillment.apply(intent);
    });
    if (!confirmed)
      throw new ConflictException({
        code: 'PAYMENT_NOT_PENDING',
        message: 'This payment is not waiting for confirmation',
      });
    this.logger.log({
      event: 'pix_key_payment_confirmed',
      paymentId: intent.id,
      byStatement: !!statementRef,
    });
    return { ...intent, status: 'paid', paidAt: now };
  }

  /** The money never came: the payment leaves the review list and the QR stops being offered. */
  async reject(id: string): Promise<PaymentIntent> {
    const intent = await this.intents.findAnyById(id);
    if (!intent || intent.provider !== 'pix_key')
      throw new NotFoundException({
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment not found',
      });
    if (intent.status !== 'pending' && intent.status !== 'expired')
      throw new ConflictException({
        code: 'PAYMENT_NOT_PENDING',
        message: 'This payment is not waiting for confirmation',
      });
    await this.intents.setStatus(intent.id, 'cancelled', [
      'pending',
      'expired',
    ]);
    return { ...intent, status: 'cancelled' };
  }

  /** Reads a statement and says which waiting payments it settles. Changes nothing. */
  async reviewStatement(
    content: string,
    now = new Date(),
  ): Promise<StatementReview> {
    let credits: StatementCredit[];
    try {
      credits = parseBankStatement(content);
    } catch (error) {
      if (!(error instanceof StatementFormatError)) throw error;
      throw new BadRequestException({
        code: 'STATEMENT_UNREADABLE',
        message:
          'Statement not recognized: export it as OFX, or as CSV with date and amount columns',
      });
    }
    const pending = await this.intents.listByProvider(
      'pix_key',
      ['pending', 'expired'],
      new Date(now.getTime() - REVIEW_DAYS * DAY_MS),
      REVIEW_LIMIT,
    );
    const matches = matchStatement(
      credits,
      pending.map((p) => ({
        id: p.id,
        txid: p.providerRef,
        amountCents: p.amountCents,
        createdAt: p.createdAt,
      })),
      await this.usedRefs(now),
    );
    return { credits: credits.length, matches };
  }

  private async usedRefs(now: Date): Promise<Set<string>> {
    const paid = await this.intents.listByProvider(
      'pix_key',
      ['paid'],
      new Date(now.getTime() - 2 * REVIEW_DAYS * DAY_MS),
      REVIEW_LIMIT * 2,
    );
    return new Set(
      paid.map((p) => p.checkout?.statementRef).filter((r): r is string => !!r),
    );
  }
}
