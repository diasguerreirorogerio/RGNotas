import type {
  StripeConfig,
  WooviConfig,
} from '@/infra/config/configuration.types';
import {
  DEFAULT_CHECKOUT_DISPLAY_NAME,
  type PaymentSettingsService,
} from './payment-settings.service';

/** Fixed settings for unit tests of the Stripe gateway and the Woovi client. */
export function fixedPaymentSettings(values: {
  stripe?: Partial<StripeConfig>;
  woovi?: Partial<WooviConfig>;
  displayName?: string;
}): PaymentSettingsService {
  const stripe = { enabled: false, secretKey: '', ...values.stripe };
  const woovi = {
    enabled: false,
    appId: '',
    webhookToken: '',
    apiUrl: '',
    ...values.woovi,
  };
  return {
    stripeConfig: () => stripe as StripeConfig,
    wooviConfig: () => woovi,
    woovi,
    checkoutDisplayName: () =>
      values.displayName ?? DEFAULT_CHECKOUT_DISPLAY_NAME,
  } as unknown as PaymentSettingsService;
}
