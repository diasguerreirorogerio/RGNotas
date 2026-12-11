import { randomBytes } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  EfiPixClient,
  assertEfiCertificate,
  type EfiCredentials,
} from '@/infra/external/efi/efi-pix.client';
import {
  PaymentSettingsService,
  type PaymentSettingsInput,
} from './payment-settings.service';
import { StripeSetupService } from './stripe-setup.service';

export type EfiCheckResult = {
  /** Our notification address without the secret token. */
  url: string;
  tokenSaved: boolean;
  /** Efí has our address (with the current token) for the Pix key. */
  registered: boolean;
  /** Efí has another address for the key (another system, or an old token). */
  registeredElsewhere: boolean;
  ready: boolean;
};

const missing = (what: string) =>
  new BadRequestException({
    code: 'EFI_SETUP_INCOMPLETE',
    message: `Save the Efí ${what} first`,
  });

/**
 * Admin → Cobrança → Efí: checks the credentials before they are saved and points the Pix key's
 * notifications to `PUBLIC_API_URL`/v1/webhooks/efi-pix/<token>, with a fresh token saved encrypted.
 */
export class EfiSetupService {
  constructor(
    private readonly settings: PaymentSettingsService,
    private readonly urls: StripeSetupService,
    private readonly clientFor: (
      credentials: EfiCredentials,
    ) => EfiPixClient = (credentials) => new EfiPixClient(credentials),
  ) {}

  /**
   * When a credential changes, the new set (merged with what is saved) must get an OAuth token from
   * Efí before anything is stored. A certificate is checked locally first.
   */
  async validate(input: PaymentSettingsInput): Promise<void> {
    if (input.efiCertificate)
      assertEfiCertificate(this.certificate(input.efiCertificate));
    const touches =
      !!input.efiClientId ||
      !!input.efiClientSecret ||
      !!input.efiCertificate ||
      input.efiSandbox !== undefined;
    if (!touches) return;
    const saved = this.settings.efiConfig();
    const clientId = input.efiClientId?.trim() || saved.clientId;
    const clientSecret = input.efiClientSecret?.trim() || saved.clientSecret;
    const certificate = input.efiCertificate
      ? this.certificate(input.efiCertificate)
      : saved.certificate;
    // Checked once the three are there: they can be saved one at a time.
    if (!clientId || !clientSecret || !certificate) return;
    await this.clientFor({
      sandbox: input.efiSandbox ?? saved.sandbox,
      clientId,
      clientSecret,
      certificate,
    }).accessToken();
  }

  /** Read-only: whether Efí notifies our address for the saved Pix key. */
  async check(): Promise<EfiCheckResult> {
    const config = this.settings.efiConfig();
    const base = this.base();
    const registeredUrl = await this.client().getWebhook(this.pixKey());
    const expected = config.webhookToken
      ? this.webhookUrl(base, config.webhookToken)
      : null;
    const registered = !!expected && registeredUrl === expected;
    return {
      url: base,
      tokenSaved: !!config.webhookToken,
      registered,
      registeredElsewhere: !!registeredUrl && !registered,
      ready: registered,
    };
  }

  /** Idempotent: a new token, then the key's notifications point to us (Efí tests the address). */
  async provision(updatedByEmail: string | null): Promise<EfiCheckResult> {
    const base = this.base();
    const client = this.client();
    const pixKey = this.pixKey();
    const previous = this.settings.efiConfig().webhookToken;
    const token = randomBytes(32).toString('base64url');
    await this.settings.save({ efiWebhookToken: token }, updatedByEmail);
    try {
      await client.setWebhook(pixKey, this.webhookUrl(base, token));
    } catch (error) {
      // Efí kept the old address: keep the token that matches it.
      await this.settings.save(
        { efiWebhookToken: previous || '' },
        updatedByEmail,
      );
      throw error;
    }
    return this.check();
  }

  private webhookUrl(base: string, token: string): string {
    // `?ignorar=`: Efí appends `/pix` to the address; this keeps it out of the path.
    return `${base}/${token}?ignorar=`;
  }

  private base(): string {
    const url = this.urls.webhookUrl()?.replace(/stripe$/, 'efi-pix');
    if (!url)
      throw new BadRequestException({
        code: 'PUBLIC_API_URL_MISSING',
        message: 'PUBLIC_API_URL is required to register the Efí webhook',
      });
    return url;
  }

  private pixKey(): string {
    const key = this.settings.efiConfig().pixKey;
    if (!key) throw missing('Pix key');
    return key;
  }

  private client(): EfiPixClient {
    const config = this.settings.efiConfig();
    if (!config.clientId || !config.clientSecret || !config.certificate)
      throw missing('Client ID, Client Secret and certificate');
    return this.clientFor({
      sandbox: config.sandbox,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      certificate: config.certificate,
    });
  }

  private certificate(base64: string): Buffer {
    return Buffer.from(base64.replace(/^data:[^,]*,/, ''), 'base64');
  }
}
