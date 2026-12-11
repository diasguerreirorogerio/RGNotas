import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CouponService } from '@/modules/coupons/application/coupon.service';
import {
  CARD_MIN_CHARGE_CENTS,
  MIN_CHARGE_CENTS,
  couponDiscount,
  type Coupon,
} from '@/modules/coupons/domain/coupon';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { BillingRepository } from '../domain/billing.repository';
import { currentPriceLock } from '../domain/price-lock';
import { StripeGateway } from '@/infra/external/stripe/stripe.gateway';
import { AccountAuditRecorder } from '@/modules/account-audit/domain/account-audit';
import { AVULSO_UNIT_CENTS } from '@/modules/credits/domain/avulso';
import type { WooviConfig } from '@/infra/config/configuration.types';
import type {
  WooviChargeCustomer,
  WooviCustomer,
} from '@/infra/external/woovi/woovi.client';
import type { BillingCycle, PlanSlug } from '@/modules/plans/domain/plan';
import {
  isCatalogPlan,
  isSellablePlan,
} from '@/modules/plans/domain/plan-catalog';
import { WOOVI_CONFIG } from '../http/woovi-webhook.controller';
import { BillingService } from './billing.service';
import {
  StripePaymentsService,
  assertCardAmount,
} from './stripe-payments.service';
import { WooviPaymentsService } from './woovi-payments.service';
import { PixKeyPaymentsService } from './pix-key-payments.service';
import { EfiPaymentsService } from './efi-payments.service';
import { PaymentSettingsService } from '@/modules/payment-settings/application/payment-settings.service';

/** `pix_key`: static QR on the platform admin's own key, confirmed by the admin. */
export type CheckoutMethod = 'pix' | 'card' | 'pix_key';

export type CheckoutRequest =
  | {
      kind: 'avulso';
      units: number;
      method: CheckoutMethod;
      customer?: Partial<WooviChargeCustomer>;
    }
  | {
      kind: 'plan';
      planSlug: PlanSlug;
      cycle: BillingCycle;
      method: CheckoutMethod;
      customer?: Partial<WooviCustomer>;
      /** Admin → Cupons; first payment only. */
      couponCode?: string;
    };

/** One entry point for "buy a plan or notes, with Pix or card". */
@Injectable()
export class CheckoutRouterService {
  constructor(
    private readonly woovi: WooviPaymentsService,
    private readonly stripe: StripePaymentsService,
    private readonly billing: BillingService,
    @Inject(WOOVI_CONFIG) private readonly wooviConfig: WooviConfig,
    private readonly audit: AccountAuditRecorder,
    private readonly pixKey: PixKeyPaymentsService,
    private readonly coupons: CouponService,
    private readonly pricing: PricingService,
    private readonly billingRepo: BillingRepository,
    private readonly efi: EfiPaymentsService,
    private readonly paymentSettings: PaymentSettingsService,
    @Optional() private readonly stripeGateway?: StripeGateway,
  ) {}

  /** Who charges the "Pix" method now: Efí only when chosen in Admin → Cobrança and complete. */
  private pixByEfi(): boolean {
    return this.paymentSettings.pixProvider() === 'efi';
  }

  /**
   * Which ways to pay the dashboard offers right now. `pix_monthly`: the monthly plan can be paid by
   * Pix (Pix Automático, Woovi only).
   */
  methods(): Record<CheckoutMethod | 'pix_monthly', boolean> {
    const pix = this.pixByEfi() ? this.efi.enabled() : this.wooviConfig.enabled;
    return {
      pix,
      pix_monthly: pix && !this.pixByEfi(),
      card: this.stripeGateway?.enabled ?? false,
      pix_key: this.pixKey.enabled(),
    };
  }

  async start(tenantId: string, request: CheckoutRequest, key: string) {
    const result = await this.route(tenantId, request, key);
    // After the provider answered; never carries the code, the link or any secret.
    await this.audit.record({
      tenantId,
      environment: null,
      action: 'billing.charge_created',
      target: {
        type: 'payment',
        id: 'paymentId' in result ? (result.paymentId ?? null) : null,
      },
      metadata:
        request.kind === 'avulso'
          ? {
              method: request.method,
              kind: request.kind,
              units: request.units,
              amount_cents: request.units * AVULSO_UNIT_CENTS,
            }
          : {
              method: request.method,
              kind: request.kind,
              plan_slug: request.planSlug,
              cycle: request.cycle,
              ...(request.couponCode
                ? { coupon: request.couponCode.trim().toUpperCase() }
                : {}),
            },
    });
    return result;
  }

  private async route(tenantId: string, request: CheckoutRequest, key: string) {
    if (typeof key !== 'string' || key.trim().length === 0 || key.length > 200)
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        message: 'Idempotency-Key must contain 1 to 200 characters',
      });
    // Only plans on sale (Admin → Planos); a retired plan can still be renewed by its subscribers.
    if (request.kind === 'plan' && !isSellablePlan(request.planSlug)) {
      const renewal =
        isCatalogPlan(request.planSlug) &&
        (request.method === 'pix_key' || request.cycle === 'annual') &&
        (await this.pixKey.renewalAllowed(tenantId, request.planSlug));
      if (!renewal)
        throw new BadRequestException({
          code: 'PLAN_NOT_AVAILABLE',
          message: 'This plan is not on sale',
        });
    }
    // Plans change at renewal (no mid-period switch between providers, no double billing).
    if (
      request.kind === 'plan' &&
      (await this.billing.hasLiveEntitlement(tenantId)) &&
      // A plan with no automatic charge (static Pix, annual) is paid again in its last days.
      !(
        (request.method === 'pix_key' || request.cycle === 'annual') &&
        (await this.pixKey.renewalAllowed(tenantId, request.planSlug))
      )
    )
      throw new ConflictException({
        code: 'PLAN_ALREADY_ACTIVE',
        message:
          'A paid plan is already active. Change it at renewal, or buy single invoices.',
      });
    const coupon =
      request.kind === 'plan' && request.couponCode?.trim()
        ? await this.coupon(tenantId, request)
        : undefined;
    if (request.method === 'pix_key')
      return this.pixKey.start(
        tenantId,
        request.kind === 'avulso'
          ? { kind: 'avulso', units: request.units }
          : {
              kind: 'plan',
              planSlug: request.planSlug,
              cycle: request.cycle,
              coupon,
            },
        key,
      );
    if (request.method === 'pix' && this.pixByEfi()) {
      if (!this.efi.enabled())
        throw new ServiceUnavailableException({
          code: 'PIX_UNAVAILABLE',
          message: 'Pix payments are not enabled',
        });
      return request.kind === 'avulso'
        ? this.efi.startAvulso(tenantId, request.units, key, request.customer)
        : this.efi.startPlan(
            tenantId,
            request.planSlug,
            request.cycle,
            key,
            coupon,
            request.customer,
          );
    }
    if (request.method === 'pix') {
      if (!this.wooviConfig.enabled)
        throw new ServiceUnavailableException({
          code: 'PIX_UNAVAILABLE',
          message: 'Pix payments are not enabled',
        });
      return request.kind === 'avulso'
        ? this.woovi.startAvulso(tenantId, request.units, key, request.customer)
        : this.woovi.startPlan(
            tenantId,
            request.planSlug,
            request.cycle,
            key,
            request.customer,
            coupon,
          );
    }
    if (request.kind === 'avulso')
      return this.stripe.start(
        tenantId,
        { kind: 'avulso', units: request.units },
        key,
      );
    if (request.cycle === 'annual')
      return this.stripe.start(
        tenantId,
        {
          kind: 'plan',
          planSlug: request.planSlug,
          cycle: 'annual',
          coupon,
        },
        key,
      );
    assertCardAmount(
      this.pricing.calculateQuote(
        request.planSlug,
        'monthly',
        await currentPriceLock(this.billingRepo, tenantId, request.planSlug),
      ).chargeTotalCents,
    );
    const session = await this.billing.checkout(
      tenantId,
      request.planSlug,
      key,
    );
    return { method: 'card' as const, url: session.url };
  }

  /** What a coupon takes off this purchase, for the checkout screen (nothing is reserved). */
  async couponPreview(
    tenantId: string,
    input: {
      code: string;
      planSlug: string;
      cycle: BillingCycle;
      method: CheckoutMethod;
    },
  ) {
    const coupon = await this.coupon(tenantId, {
      kind: 'plan',
      planSlug: input.planSlug,
      cycle: input.cycle,
      method: input.method,
      couponCode: input.code,
    });
    const quote = this.pricing.calculateQuote(
      input.planSlug,
      input.cycle,
      await currentPriceLock(this.billingRepo, tenantId, input.planSlug),
    );
    const discountCents = couponDiscount(
      coupon,
      quote.chargeTotalCents,
      input.method === 'card' ? CARD_MIN_CHARGE_CENTS : MIN_CHARGE_CENTS,
    );
    return {
      code: coupon.code,
      description: coupon.description,
      percentOff: coupon.percentOff,
      amountOffCents: coupon.amountOffCents,
      priceCents: quote.chargeTotalCents,
      discountCents,
      totalCents: quote.chargeTotalCents - discountCents,
    };
  }

  /**
   * A coupon discounts one charge, so it cannot ride on an automatic monthly charge (card
   * subscription or Pix Automático): only on the annual plan and on Pix to the account key.
   */
  private coupon(
    tenantId: string,
    request: Extract<CheckoutRequest, { kind: 'plan' }>,
  ): Promise<Coupon> {
    if (request.cycle === 'monthly' && request.method !== 'pix_key')
      throw new UnprocessableEntityException({
        code: 'COUPON_METHOD_UNSUPPORTED',
        message:
          'Coupons apply to the annual plan or to Pix to the account key, not to automatic monthly charges',
      });
    return this.coupons.resolve({
      code: request.couponCode!,
      tenantId,
      planSlug: request.planSlug,
      cycle: request.cycle,
    });
  }
}
