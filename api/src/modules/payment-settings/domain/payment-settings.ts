/** What the platform admin saved on the Cobrança page. Secrets are stored encrypted. */
export interface StoredPaymentSettings {
  stripeEnabled: boolean | null;
  stripeSecretKeyEnc: string | null;
  stripeWebhookSecretEnc: string | null;
  stripePortalConfigurationId: string | null;
  stripeWebhookEndpointId: string | null;
  wooviEnabled: boolean | null;
  wooviAppIdEnc: string | null;
  wooviWebhookTokenEnc: string | null;
  checkoutDisplayName: string | null;
  /** Static Pix on the admin's own key (no provider API): confirmed by hand or by statement. */
  pixKeyEnabled: boolean | null;
  pixKey: string | null;
  /** Receiver name and city printed in the QR (max 25 and 15 characters). */
  pixKeyName: string | null;
  pixKeyCity: string | null;
  updatedAt: Date | null;
  updatedByEmail: string | null;
}

export const EMPTY_PAYMENT_SETTINGS: StoredPaymentSettings = {
  stripeEnabled: null,
  stripeSecretKeyEnc: null,
  stripeWebhookSecretEnc: null,
  stripePortalConfigurationId: null,
  stripeWebhookEndpointId: null,
  wooviEnabled: null,
  wooviAppIdEnc: null,
  wooviWebhookTokenEnc: null,
  checkoutDisplayName: null,
  pixKeyEnabled: null,
  pixKey: null,
  pixKeyName: null,
  pixKeyCity: null,
  updatedAt: null,
  updatedByEmail: null,
};

/** One row for the whole instance; null fields fall back to the environment (.env). */
export abstract class PaymentSettingsRepository {
  abstract load(): Promise<StoredPaymentSettings>;
  abstract save(
    patch: Partial<StoredPaymentSettings>,
    updatedByEmail: string | null,
  ): Promise<void>;
}
