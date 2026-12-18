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
  /** Efí Pix API (mTLS): credentials and the .p12 (base64) encrypted; the Pix key is public. */
  efiEnabled: boolean | null;
  efiSandbox: boolean | null;
  efiClientIdEnc: string | null;
  efiClientSecretEnc: string | null;
  efiCertificateEnc: string | null;
  efiPixKey: string | null;
  efiWebhookTokenEnc: string | null;
  /** Who charges the "Pix" checkout method; null = Woovi. */
  pixProvider: 'woovi' | 'efi' | null;
  /** Renewal invoice e-mails (on when unset), the days before the due date ("7,1") and the grace. */
  renewalNoticesEnabled: boolean | null;
  renewalNoticeDays: string | null;
  paymentGraceDays: number | null;
  /** Days after the grace before an unpaid account is suspended (15 when unset, 0 = never). */
  nonpaymentSuspendDays: number | null;
  /** Notes a new account gets once at sign-up (0 when unset). */
  welcomeFreeNotes: number | null;
  /** Instance mode chosen in the admin; null: DEPLOYMENT_MODE of the .env. Applies on restart. */
  deploymentMode: 'cloud' | 'self_hosted' | null;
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
  efiEnabled: null,
  efiSandbox: null,
  efiClientIdEnc: null,
  efiClientSecretEnc: null,
  efiCertificateEnc: null,
  efiPixKey: null,
  efiWebhookTokenEnc: null,
  pixProvider: null,
  renewalNoticesEnabled: null,
  renewalNoticeDays: null,
  paymentGraceDays: null,
  nonpaymentSuspendDays: null,
  welcomeFreeNotes: null,
  deploymentMode: null,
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
