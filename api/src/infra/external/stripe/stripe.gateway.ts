import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import Stripe from 'stripe';
import type { StripeConfig } from '@/infra/config/configuration.types';
import { PaymentSettingsService } from '@/modules/payment-settings/application/payment-settings.service';

export const BILLING_API_VERSION = '2026-11-18.endive';

export function createStripeClient(secretKey: string): Stripe {
  return new Stripe(secretKey, {
    apiVersion: BILLING_API_VERSION,
    timeout: 10_000,
    maxNetworkRetries: 1,
  });
}

/**
 * The Stripe client follows the key saved on Admin → Cobrança (or STRIPE_SECRET_KEY):
 * a new key takes effect without a restart.
 */
@Injectable()
export class StripeGateway {
  private client: { key: string; stripe: Stripe } | null = null;
  constructor(private readonly settings: PaymentSettingsService) {}

  get config(): StripeConfig {
    return this.settings.stripeConfig();
  }

  get stripe(): Stripe {
    const { enabled, secretKey } = this.config;
    if (!enabled || !secretKey)
      throw new ServiceUnavailableException({
        code: 'BILLING_UNAVAILABLE',
        message: 'Stripe billing is not configured',
      });
    if (this.client?.key !== secretKey)
      this.client = { key: secretKey, stripe: createStripeClient(secretKey) };
    return this.client.stripe;
  }

  get enabled(): boolean {
    const { enabled, secretKey } = this.config;
    return enabled && !!secretKey;
  }

  /** Name shown on the Stripe Checkout page. */
  get displayName(): string {
    return this.settings.checkoutDisplayName();
  }
}
