import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  StripeConfig,
  WooviConfig,
} from '@/infra/config/configuration.types';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import {
  EMPTY_PAYMENT_SETTINGS,
  PaymentSettingsRepository,
  type StoredPaymentSettings,
} from '../domain/payment-settings';
import {
  DEFAULT_NONPAYMENT_SUSPEND_DAYS,
  DEFAULT_PAYMENT_GRACE_DAYS,
  setPaymentGraceDays,
} from '@/modules/billing/domain/billing-policy';

/** Name shown on the Stripe Checkout page when the admin set none. */
export const DEFAULT_CHECKOUT_DISPLAY_NAME = 'RGNotas';
/** Other processes (worker, other API replicas) pick a change up within this time. */
const REFRESH_MS = 30_000;
/** Renewal invoice e-mails: days before the due date when the admin chose none. */
export const DEFAULT_RENEWAL_NOTICE_DAYS = [7, 1];

/** "7, 3,1" → [7, 3, 1]: whole days from 1 to 60, no repeats, largest first, at most 5. */
export function parseNoticeDays(value: string | null | undefined): number[] {
  if (value === null || value === undefined)
    return [...DEFAULT_RENEWAL_NOTICE_DAYS];
  const days = value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => /^\d{1,2}$/.test(part))
    .map(Number)
    .filter((day) => day >= 1 && day <= 60);
  return [...new Set(days)].sort((a, b) => b - a).slice(0, 5);
}

/** Empty goes back to the default; "0" (or nothing valid) means no notice before the due date. */
function noticeDaysToStore(
  value: string | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value.trim() === '') return null;
  return parseNoticeDays(value).join(',') || '0';
}

export interface RenewalNoticeConfig {
  enabled: boolean;
  /** Days before the due date, largest first; empty = only on the due date and after it. */
  days: number[];
  graceDays: number;
  /** Days after the grace before an unpaid account is suspended; 0 = never. */
  suspendDays: number;
}

export type SecretSource = 'panel' | 'env' | 'none';

/** Plain values the admin page may show; never a secret, only where it comes from and its last 4. */
export interface PaymentSettingsView {
  stripe: {
    enabled: boolean;
    enabledSource: 'panel' | 'env';
    secretKey: { source: SecretSource; last4: string | null; live: boolean };
    webhookSecret: { source: SecretSource };
    portalConfigurationId: string | null;
    webhookEndpointId: string | null;
  };
  woovi: {
    enabled: boolean;
    enabledSource: 'panel' | 'env';
    appId: { source: SecretSource; last4: string | null };
    webhookToken: { source: SecretSource };
  };
  /** Static Pix on the admin's own key: not a secret (it is printed in every QR). */
  pixKey: {
    enabled: boolean;
    /** Switched on and complete (key, name and city): customers see the option. */
    ready: boolean;
    key: string | null;
    name: string | null;
    city: string | null;
  };
  /** Efí Pix API: never a credential, only whether each one is saved. */
  efi: {
    enabled: boolean;
    /** Switched on and complete: the "Pix" method can use it. */
    ready: boolean;
    sandbox: boolean;
    clientId: { saved: boolean; last4: string | null };
    clientSecret: { saved: boolean };
    certificate: { saved: boolean };
    pixKey: string | null;
    webhookToken: { saved: boolean };
  };
  /** Who charges the "Pix" checkout method. */
  pixProvider: 'woovi' | 'efi';
  renewalNotices: RenewalNoticeConfig;
  /** Notes a new account gets once at sign-up; 0 = none. */
  welcomeFreeNotes: number;
  checkoutDisplayName: string;
  updatedAt: string | null;
  updatedByEmail: string | null;
}

export type PaymentSettingsInput = {
  stripeEnabled?: boolean;
  /** A new value replaces the stored one; an empty string removes it (back to .env). */
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  stripePortalConfigurationId?: string;
  stripeWebhookEndpointId?: string;
  wooviEnabled?: boolean;
  wooviAppId?: string;
  wooviWebhookToken?: string;
  checkoutDisplayName?: string;
  pixKeyEnabled?: boolean;
  pixKey?: string;
  pixKeyName?: string;
  pixKeyCity?: string;
  efiEnabled?: boolean;
  efiSandbox?: boolean;
  /** A new value replaces the stored one; an empty string removes it. */
  efiClientId?: string;
  efiClientSecret?: string;
  /** The .p12 in base64; an empty string removes it. */
  efiCertificate?: string;
  efiPixKey?: string;
  efiWebhookToken?: string;
  pixProvider?: 'woovi' | 'efi';
  renewalNoticesEnabled?: boolean;
  /** "7,1"; an empty string goes back to the default. */
  renewalNoticeDays?: string;
  paymentGraceDays?: number;
  nonpaymentSuspendDays?: number;
  welcomeFreeNotes?: number;
};

/** What a static Pix QR needs; `ready` only when it is switched on and complete. */
export interface PixKeyConfig {
  ready: boolean;
  key: string;
  name: string;
  city: string;
}

/** What the Efí client and the webhook need; `ready` only when on and complete. */
export interface EfiConfig {
  ready: boolean;
  sandbox: boolean;
  clientId: string;
  clientSecret: string;
  certificate: Buffer | null;
  pixKey: string;
  webhookToken: string;
}

type Decrypted = {
  stripeSecretKey: string | null;
  stripeWebhookSecret: string | null;
  wooviAppId: string | null;
  wooviWebhookToken: string | null;
  efiClientId: string | null;
  efiClientSecret: string | null;
  efiCertificate: string | null;
  efiWebhookToken: string | null;
};

const last4 = (value: string) => (value ? value.slice(-4) : null);
const emptyToNull = (value: string | undefined) =>
  value === undefined ? undefined : value.trim() === '' ? null : value.trim();

/**
 * Payment settings the platform admin edits on the Cobrança page, over the .env defaults.
 * Reads are synchronous (a snapshot refreshed every 30 s and right after a save), so the
 * Stripe gateway and the Woovi client keep their synchronous shape.
 */
@Injectable()
export class PaymentSettingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentSettingsService.name);
  private readonly envStripe: StripeConfig;
  private readonly envWoovi: WooviConfig;
  private stored: StoredPaymentSettings = { ...EMPTY_PAYMENT_SETTINGS };
  private secrets: Decrypted = {
    stripeSecretKey: null,
    stripeWebhookSecret: null,
    wooviAppId: null,
    wooviWebhookToken: null,
    efiClientId: null,
    efiClientSecret: null,
    efiCertificate: null,
    efiWebhookToken: null,
  };
  private timer: NodeJS.Timeout | null = null;
  /** Stable object handed to the Woovi client and webhook: its fields always read the snapshot. */
  readonly woovi: WooviConfig;

  constructor(
    config: ConfigService,
    private readonly repository: PaymentSettingsRepository,
    private readonly cipher: SecretsCipherService,
  ) {
    this.envStripe = config.getOrThrow<StripeConfig>('stripe');
    this.envWoovi = config.getOrThrow<WooviConfig>('woovi');
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.woovi = {
      get enabled() {
        return self.wooviConfig().enabled;
      },
      get appId() {
        return self.wooviConfig().appId;
      },
      get webhookToken() {
        return self.wooviConfig().webhookToken;
      },
      get apiUrl() {
        return self.wooviConfig().apiUrl;
      },
    };
  }

  async onModuleInit(): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Never throws: a database or decryption problem keeps the last good snapshot. */
  async refresh(): Promise<void> {
    try {
      const stored = await this.repository.load();
      this.stored = stored;
      setPaymentGraceDays(stored.paymentGraceDays);
      this.secrets = {
        stripeSecretKey: this.open(stored.stripeSecretKeyEnc),
        stripeWebhookSecret: this.open(stored.stripeWebhookSecretEnc),
        wooviAppId: this.open(stored.wooviAppIdEnc),
        wooviWebhookToken: this.open(stored.wooviWebhookTokenEnc),
        efiClientId: this.open(stored.efiClientIdEnc),
        efiClientSecret: this.open(stored.efiClientSecretEnc),
        efiCertificate: this.open(stored.efiCertificateEnc),
        efiWebhookToken: this.open(stored.efiWebhookTokenEnc),
      };
    } catch (error) {
      this.logger.error({
        event: 'payment_settings_refresh_failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  stripeConfig(): StripeConfig {
    const s = this.stored;
    return {
      ...this.envStripe,
      enabled: s.stripeEnabled ?? this.envStripe.enabled,
      secretKey: this.secrets.stripeSecretKey ?? this.envStripe.secretKey,
      platformWebhookSecret:
        this.secrets.stripeWebhookSecret ??
        this.envStripe.platformWebhookSecret,
      portalConfigurationId:
        s.stripePortalConfigurationId ?? this.envStripe.portalConfigurationId,
    };
  }

  wooviConfig(): WooviConfig {
    return {
      ...this.envWoovi,
      enabled: this.stored.wooviEnabled ?? this.envWoovi.enabled,
      appId: this.secrets.wooviAppId ?? this.envWoovi.appId,
      webhookToken:
        this.secrets.wooviWebhookToken ?? this.envWoovi.webhookToken,
    };
  }

  efiConfig(): EfiConfig {
    const s = this.stored;
    const clientId = this.secrets.efiClientId ?? '';
    const clientSecret = this.secrets.efiClientSecret ?? '';
    const certificate = this.secrets.efiCertificate
      ? Buffer.from(this.secrets.efiCertificate, 'base64')
      : null;
    const pixKey = s.efiPixKey ?? '';
    return {
      ready:
        s.efiEnabled === true &&
        !!clientId &&
        !!clientSecret &&
        !!certificate &&
        !!pixKey,
      sandbox: s.efiSandbox ?? true,
      clientId,
      clientSecret,
      certificate,
      pixKey,
      webhookToken: this.secrets.efiWebhookToken ?? '',
    };
  }

  /** Who charges the "Pix" method: Efí only when the admin chose it. */
  pixProvider(): 'woovi' | 'efi' {
    return this.stored.pixProvider ?? 'woovi';
  }

  pixKeyConfig(): PixKeyConfig {
    const s = this.stored;
    const key = s.pixKey ?? '';
    const name = s.pixKeyName ?? '';
    const city = s.pixKeyCity ?? '';
    return {
      ready: s.pixKeyEnabled === true && !!key && !!name && !!city,
      key,
      name,
      city,
    };
  }

  renewalNoticeConfig(): RenewalNoticeConfig {
    const s = this.stored;
    const grace = s.paymentGraceDays;
    const suspend = s.nonpaymentSuspendDays;
    return {
      enabled: s.renewalNoticesEnabled ?? true,
      days: parseNoticeDays(s.renewalNoticeDays),
      graceDays:
        grace !== null && grace >= 0 && grace <= 30
          ? grace
          : DEFAULT_PAYMENT_GRACE_DAYS,
      suspendDays:
        suspend !== null && suspend >= 0 && suspend <= 90
          ? suspend
          : DEFAULT_NONPAYMENT_SUSPEND_DAYS,
    };
  }

  /** Notes a new account gets once at sign-up; none until the admin chooses a number. */
  welcomeFreeNotes(): number {
    const notes = this.stored.welcomeFreeNotes;
    return notes !== null && notes >= 0 && notes <= 100 ? notes : 0;
  }

  /** Only the name the admin saved (no default brand): the issuer printed on invoices. */
  savedDisplayName(): string | null {
    return this.stored.checkoutDisplayName;
  }

  checkoutDisplayName(): string {
    return this.stored.checkoutDisplayName ?? DEFAULT_CHECKOUT_DISPLAY_NAME;
  }

  view(): PaymentSettingsView {
    const s = this.stored;
    const stripe = this.stripeConfig();
    const woovi = this.wooviConfig();
    const source = (panel: string | null, env: string): SecretSource =>
      panel ? 'panel' : env ? 'env' : 'none';
    return {
      stripe: {
        enabled: stripe.enabled,
        enabledSource: s.stripeEnabled === null ? 'env' : 'panel',
        secretKey: {
          source: source(
            this.secrets.stripeSecretKey,
            this.envStripe.secretKey,
          ),
          last4: last4(stripe.secretKey),
          live: stripe.secretKey.startsWith('sk_live_'),
        },
        webhookSecret: {
          source: source(
            this.secrets.stripeWebhookSecret,
            this.envStripe.platformWebhookSecret,
          ),
        },
        portalConfigurationId: stripe.portalConfigurationId || null,
        webhookEndpointId: s.stripeWebhookEndpointId,
      },
      woovi: {
        enabled: woovi.enabled,
        enabledSource: s.wooviEnabled === null ? 'env' : 'panel',
        appId: {
          source: source(this.secrets.wooviAppId, this.envWoovi.appId),
          last4: last4(woovi.appId),
        },
        webhookToken: {
          source: source(
            this.secrets.wooviWebhookToken,
            this.envWoovi.webhookToken,
          ),
        },
      },
      pixKey: {
        enabled: s.pixKeyEnabled === true,
        ready: this.pixKeyConfig().ready,
        key: s.pixKey,
        name: s.pixKeyName,
        city: s.pixKeyCity,
      },
      efi: (() => {
        const efi = this.efiConfig();
        return {
          enabled: s.efiEnabled === true,
          ready: efi.ready,
          sandbox: efi.sandbox,
          clientId: { saved: !!efi.clientId, last4: last4(efi.clientId) },
          clientSecret: { saved: !!efi.clientSecret },
          certificate: { saved: !!efi.certificate },
          pixKey: s.efiPixKey,
          webhookToken: { saved: !!efi.webhookToken },
        };
      })(),
      pixProvider: this.pixProvider(),
      renewalNotices: this.renewalNoticeConfig(),
      welcomeFreeNotes: this.welcomeFreeNotes(),
      checkoutDisplayName: this.checkoutDisplayName(),
      updatedAt: s.updatedAt?.toISOString() ?? null,
      updatedByEmail: s.updatedByEmail,
    };
  }

  async save(
    input: PaymentSettingsInput,
    updatedByEmail: string | null,
  ): Promise<void> {
    const seal = (value: string | undefined) => {
      const v = emptyToNull(value);
      return v === undefined || v === null ? v : this.cipher.encrypt(v);
    };
    await this.repository.save(
      {
        stripeEnabled: input.stripeEnabled,
        stripeSecretKeyEnc: seal(input.stripeSecretKey),
        stripeWebhookSecretEnc: seal(input.stripeWebhookSecret),
        stripePortalConfigurationId: emptyToNull(
          input.stripePortalConfigurationId,
        ),
        stripeWebhookEndpointId: emptyToNull(input.stripeWebhookEndpointId),
        wooviEnabled: input.wooviEnabled,
        wooviAppIdEnc: seal(input.wooviAppId),
        wooviWebhookTokenEnc: seal(input.wooviWebhookToken),
        checkoutDisplayName: emptyToNull(input.checkoutDisplayName),
        pixKeyEnabled: input.pixKeyEnabled,
        pixKey: emptyToNull(input.pixKey),
        pixKeyName: emptyToNull(input.pixKeyName),
        pixKeyCity: emptyToNull(input.pixKeyCity),
        efiEnabled: input.efiEnabled,
        efiSandbox: input.efiSandbox,
        efiClientIdEnc: seal(input.efiClientId),
        efiClientSecretEnc: seal(input.efiClientSecret),
        efiCertificateEnc: seal(input.efiCertificate),
        efiPixKey: emptyToNull(input.efiPixKey),
        efiWebhookTokenEnc: seal(input.efiWebhookToken),
        pixProvider: input.pixProvider,
        renewalNoticesEnabled: input.renewalNoticesEnabled,
        renewalNoticeDays: noticeDaysToStore(input.renewalNoticeDays),
        paymentGraceDays: input.paymentGraceDays,
        nonpaymentSuspendDays: input.nonpaymentSuspendDays,
        welcomeFreeNotes: input.welcomeFreeNotes,
      },
      updatedByEmail,
    );
    await this.refresh();
  }

  /** The instance mode saved in the admin; null when the .env decides. */
  storedDeploymentMode(): StoredPaymentSettings['deploymentMode'] {
    return this.stored.deploymentMode;
  }

  /** Null hands the choice back to DEPLOYMENT_MODE of the .env. Applies when the processes restart. */
  async saveDeploymentMode(
    mode: StoredPaymentSettings['deploymentMode'],
    updatedByEmail: string,
  ): Promise<void> {
    await this.repository.save({ deploymentMode: mode }, updatedByEmail);
    await this.refresh();
  }

  private open(value: string | null): string | null {
    if (!value) return null;
    try {
      return this.cipher.decrypt(value);
    } catch {
      // A changed SECRETS_ENCRYPTION_KEY: fall back to .env until the admin saves the key again.
      this.logger.error({ event: 'payment_settings_secret_unreadable' });
      return null;
    }
  }
}
