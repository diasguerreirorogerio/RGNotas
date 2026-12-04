import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Stripe from 'stripe';
import type { AppConfig } from '@/infra/config/configuration.types';
import {
  BILLING_API_VERSION,
  createStripeClient,
} from '@/infra/external/stripe/stripe.gateway';
import { SUPPORTED_STRIPE_EVENTS } from '@/modules/billing/domain/stripe-webhook-events';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { PaymentSettingsService } from './payment-settings.service';

/** Internal markers on Stripe objects; the customer never sees them. */
const PRODUCT_MARKER = 'rgnotas_product';
const PORTAL_MARKER = 'rgnotas_configuration';
const PORTAL_KEY = 'rgnotas_monthly_billing';

export type StripePlanStatus = {
  slug: string;
  name: string;
  amountCents: number;
  /** The monthly price exists in Stripe with the current amount. */
  ready: boolean;
};

export type StripeCheckResult = {
  account: { id: string; name: string | null; live: boolean };
  plans: StripePlanStatus[];
  portalReady: boolean;
  webhook: {
    url: string | null;
    ready: boolean;
    status: string | null;
  };
};

const lookupKey = (slug: string) => `rgnotas_${slug}_monthly`;

/**
 * What `yarn stripe:provision` did, from Admin → Cobrança: monthly prices for every paid plan,
 * the customer portal and the webhook (its signing secret is saved encrypted, never shown).
 */
@Injectable()
export class StripeSetupService {
  constructor(
    private readonly settings: PaymentSettingsService,
    private readonly pricing: PricingService,
    private readonly config: ConfigService,
  ) {}

  /** `https://api.example.com/v1/webhooks/stripe`, or null without PUBLIC_API_URL. */
  webhookUrl(): string | null {
    const app = this.config.get<AppConfig>('app');
    if (!app?.publicApiUrl) return null;
    const base = app.publicApiUrl.replace(/\/+$/, '');
    return `${base}/${app.apiPrefix}/webhooks/stripe`;
  }

  /** `https://api.example.com/v1/webhooks/woovi`, or null without PUBLIC_API_URL. */
  wooviWebhookUrl(): string | null {
    return this.webhookUrl()?.replace(/stripe$/, 'woovi') ?? null;
  }

  /** Asks Stripe whether a key works before it is saved. */
  async validateKey(secretKey: string): Promise<void> {
    if (!/^(sk|rk)_(live|test)_[A-Za-z0-9]+$/.test(secretKey))
      throw new BadRequestException({
        code: 'STRIPE_KEY_INVALID',
        message: 'A Stripe secret key starts with sk_live_ or sk_test_',
      });
    await this.account(createStripeClient(secretKey), secretKey);
  }

  /** Read-only: does the key work, and is everything the checkout needs in place? */
  async check(): Promise<StripeCheckResult> {
    const stripe = this.client();
    const account = await this.account(stripe);
    const plans: StripePlanStatus[] = [];
    for (const quote of this.quotes()) {
      const { data } = await stripe.prices.list({
        lookup_keys: [lookupKey(quote.slug)],
        active: true,
      });
      const price = data.find((p) => p.lookup_key === lookupKey(quote.slug));
      plans.push({
        slug: quote.slug,
        name: quote.name,
        amountCents: quote.basePriceCents,
        ready: !!price && this.priceMatches(price, quote.basePriceCents),
      });
    }
    const { portalConfigurationId } = this.settings.stripeConfig();
    const view = this.settings.view();
    let webhookStatus: string | null = null;
    if (view.stripe.webhookEndpointId) {
      try {
        webhookStatus = (
          await stripe.webhookEndpoints.retrieve(view.stripe.webhookEndpointId)
        ).status;
      } catch {
        webhookStatus = null;
      }
    }
    return {
      account,
      plans,
      portalReady: !!portalConfigurationId,
      webhook: {
        url: this.webhookUrl(),
        ready:
          view.stripe.webhookSecret.source !== 'none' &&
          (webhookStatus === null || webhookStatus === 'enabled'),
        status: webhookStatus,
      },
    };
  }

  /** Idempotent: run it again after a price change or a new key. */
  async provision(updatedByEmail: string | null): Promise<StripeCheckResult> {
    const stripe = this.client();
    await this.account(stripe);
    const displayName = this.settings.checkoutDisplayName();
    for (const quote of this.quotes())
      await this.provisionPlan(stripe, quote, displayName);
    const portalId = await this.provisionPortal(stripe, displayName);
    await this.settings.save(
      { stripePortalConfigurationId: portalId },
      updatedByEmail,
    );
    await this.provisionWebhook(stripe, updatedByEmail);
    return this.check();
  }

  /**
   * After Admin → Planos changes a plan: its card price with the new amount (existing
   * subscriptions keep the old price). Never throws: the result says what happened, and
   * "Preparar Stripe" in Admin → Cobrança does the same later.
   */
  async provisionOne(
    slug: string,
  ): Promise<'updated' | 'not_configured' | 'not_for_sale' | 'failed'> {
    const { enabled, secretKey } = this.settings.stripeConfig();
    // Card payments off: the prices are created when it is turned on ("Preparar Stripe").
    if (!enabled || !secretKey) return 'not_configured';
    const quote = this.quotes().find((q) => q.slug === slug);
    if (!quote) return 'not_for_sale';
    let timer: NodeJS.Timeout | undefined;
    try {
      // The admin is waiting on the save: a slow Stripe answers "failed", not a hung page.
      await Promise.race([
        this.provisionPlan(
          this.client(),
          quote,
          this.settings.checkoutDisplayName(),
        ),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), 15_000);
        }),
      ]);
      return 'updated';
    } catch {
      return 'failed';
    } finally {
      clearTimeout(timer);
    }
  }

  private client(): Stripe {
    const { secretKey } = this.settings.stripeConfig();
    if (!secretKey)
      throw new BadRequestException({
        code: 'STRIPE_KEY_MISSING',
        message: 'Save the Stripe secret key first',
      });
    return createStripeClient(secretKey);
  }

  private async account(
    stripe: Stripe,
    secretKey = this.settings.stripeConfig().secretKey,
  ): Promise<StripeCheckResult['account']> {
    try {
      const account = await stripe.accounts.retrieveCurrent();
      return {
        id: account.id,
        name:
          account.settings?.dashboard?.display_name ??
          account.business_profile?.name ??
          null,
        live: /^(sk|rk)_live_/.test(secretKey),
      };
    } catch (error) {
      const type = (error as { type?: string }).type;
      if (type === 'StripeAuthenticationError')
        throw new BadRequestException({
          code: 'STRIPE_KEY_INVALID',
          message: 'Stripe rejected the secret key',
        });
      throw new ServiceUnavailableException({
        code: 'STRIPE_UNREACHABLE',
        message: 'Stripe did not answer. Try again.',
      });
    }
  }

  private quotes() {
    return this.pricing
      .listSellableQuotes('monthly')
      .filter((quote) => quote.basePriceCents > 0);
  }

  private priceMatches(price: Stripe.Price, amount: number): boolean {
    return (
      price.active &&
      price.currency === 'brl' &&
      price.unit_amount === amount &&
      price.recurring?.interval === 'month' &&
      price.recurring.usage_type === 'licensed'
    );
  }

  private async provisionPlan(
    stripe: Stripe,
    quote: ReturnType<StripeSetupService['quotes']>[number],
    displayName: string,
  ): Promise<void> {
    const marker = `rgnotas:${quote.slug}`;
    const productName = `${displayName} ${quote.name}`;
    let product: Stripe.Product | undefined;
    for await (const candidate of stripe.products.list({ limit: 100 }))
      if (candidate.metadata[PRODUCT_MARKER] === marker) {
        product = candidate;
        break;
      }
    if (!product)
      product = await stripe.products.create(
        { name: productName, metadata: { [PRODUCT_MARKER]: marker } },
        { idempotencyKey: `${marker}:${productName}` },
      );
    else if (product.name !== productName || !product.active)
      product = await stripe.products.update(product.id, {
        name: productName,
        active: true,
      });
    const lookup = lookupKey(quote.slug);
    const metadata = {
      plan_slug: quote.slug,
      kind: 'base',
      included: String(quote.monthlyAllowance),
      version: '2',
    };
    const existing = (
      await stripe.prices.list({ lookup_keys: [lookup], limit: 100 })
    ).data.find((p) => p.lookup_key === lookup);
    if (existing && this.priceMatches(existing, quote.basePriceCents)) {
      await stripe.prices.update(existing.id, { metadata });
      return;
    }
    await stripe.prices.create(
      {
        product: product.id,
        currency: 'brl',
        unit_amount: quote.basePriceCents,
        tax_behavior: 'unspecified',
        metadata,
        lookup_key: lookup,
        transfer_lookup_key: true,
        recurring: { interval: 'month' },
      },
      {
        idempotencyKey: `${lookup}:${quote.basePriceCents}:${existing?.id ?? 'new'}`,
      },
    );
    if (existing) await stripe.prices.update(existing.id, { active: false });
  }

  private async provisionPortal(
    stripe: Stripe,
    displayName: string,
  ): Promise<string> {
    let portal: Stripe.BillingPortal.Configuration | undefined;
    for await (const candidate of stripe.billingPortal.configurations.list({
      limit: 100,
    }))
      if (candidate.metadata?.[PORTAL_MARKER] === PORTAL_KEY) {
        portal = candidate;
        break;
      }
    const params: Stripe.BillingPortal.ConfigurationCreateParams = {
      metadata: { [PORTAL_MARKER]: PORTAL_KEY },
      default_return_url: this.settings.stripeConfig().checkoutCancelUrl,
      business_profile: { headline: `Gerenciar cobrança ${displayName}` },
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        subscription_cancel: { enabled: true, mode: 'at_period_end' },
        subscription_update: { enabled: false },
      },
    };
    portal = portal
      ? await stripe.billingPortal.configurations.update(portal.id, params)
      : await stripe.billingPortal.configurations.create(params);
    return portal.id;
  }

  /**
   * Stripe shows a webhook's signing secret only when it is created. An endpoint at our URL
   * without a known secret is replaced, so the new secret can be saved.
   */
  private async provisionWebhook(
    stripe: Stripe,
    updatedByEmail: string | null,
  ): Promise<void> {
    const url = this.webhookUrl();
    if (!url)
      throw new BadRequestException({
        code: 'PUBLIC_API_URL_MISSING',
        message: 'PUBLIC_API_URL is required to register the Stripe webhook',
      });
    const events = Array.from(
      SUPPORTED_STRIPE_EVENTS,
    ) as Stripe.WebhookEndpointCreateParams.EnabledEvent[];
    const view = this.settings.view();
    const atUrl = (
      await stripe.webhookEndpoints.list({ limit: 100 })
    ).data.filter((endpoint) => endpoint.url === url);
    const existing =
      atUrl.find((endpoint) => endpoint.id === view.stripe.webhookEndpointId) ??
      atUrl[0];
    const knownSecret =
      !!existing &&
      existing.id === view.stripe.webhookEndpointId &&
      view.stripe.webhookSecret.source === 'panel';
    if (existing && knownSecret) {
      await stripe.webhookEndpoints.update(existing.id, {
        enabled_events: events,
        disabled: false,
      });
      return;
    }
    if (existing) await stripe.webhookEndpoints.del(existing.id);
    const created = await stripe.webhookEndpoints.create({
      url,
      enabled_events: events,
      api_version: BILLING_API_VERSION,
    });
    await this.settings.save(
      {
        stripeWebhookEndpointId: created.id,
        stripeWebhookSecret: created.secret ?? '',
      },
      updatedByEmail,
    );
  }
}
