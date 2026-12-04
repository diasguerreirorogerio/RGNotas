import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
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
import { StripePaymentsService } from './stripe-payments.service';
import { WooviPaymentsService } from './woovi-payments.service';
import { PixKeyPaymentsService } from './pix-key-payments.service';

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
    @Optional() private readonly stripeGateway?: StripeGateway,
  ) {}

  /** Which ways to pay the dashboard offers right now. */
  methods(): Record<CheckoutMethod, boolean> {
    return {
      pix: this.wooviConfig.enabled,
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
    if (request.method === 'pix_key')
      return this.pixKey.start(
        tenantId,
        request.kind === 'avulso'
          ? { kind: 'avulso', units: request.units }
          : {
              kind: 'plan',
              planSlug: request.planSlug,
              cycle: request.cycle,
            },
        key,
      );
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
        { kind: 'plan', planSlug: request.planSlug, cycle: 'annual' },
        key,
      );
    const session = await this.billing.checkout(
      tenantId,
      request.planSlug,
      key,
    );
    return { method: 'card' as const, url: session.url };
  }
}
