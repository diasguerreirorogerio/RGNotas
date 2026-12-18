import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '@/infra/config/configuration.types';
import {
  EfiPixClient,
  assertEfiCertificate,
  type EfiCredentials,
} from '@/infra/external/efi/efi-pix.client';
import { EfiBilletClient } from '@/infra/external/efi/efi-billet.client';
import { WooviClient } from '@/infra/external/woovi/woovi.client';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import { normalizePixKey } from '@/modules/billing/domain/pix-br-code';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  ReceivablesRepository,
  type PixAccount,
  type PixProvider,
} from '../domain/receivable';
import { efiGateway, wooviGateway, type PixGateway } from './pix-gateway';

/** Woovi's two worlds: a sandbox App ID only works on the sandbox API. */
export const WOOVI_API_URLS: Record<ExecutionEnvironment, string> = {
  test: 'https://api.woovi-sandbox.com/api/v1',
  live: 'https://api.woovi.com/api/v1',
};

export const PIX_PAID_EVENT = 'OPENPIX:CHARGE_COMPLETED';
const WEBHOOK_NAME = 'Cobranças das notas';

export type WooviClientFactory = (
  appId: string,
  environment: ExecutionEnvironment,
) => WooviClient;

export const WOOVI_CLIENT_FACTORY = Symbol('WOOVI_CLIENT_FACTORY');

export const defaultWooviClientFactory: WooviClientFactory = (
  appId,
  environment,
) =>
  new WooviClient({
    enabled: true,
    appId,
    webhookToken: '',
    apiUrl: WOOVI_API_URLS[environment],
  });

/** Test → Efí homologação; live → the real Efí API. */
export type EfiClientFactory = (credentials: EfiCredentials) => EfiPixClient;

export const EFI_ACCOUNT_CLIENT_FACTORY = Symbol('EFI_ACCOUNT_CLIENT_FACTORY');

export const defaultEfiClientFactory: EfiClientFactory = (credentials) =>
  new EfiPixClient(credentials);

/** Boletos of the same Efí application (API Cobranças). */
export type EfiBilletClientFactory = (
  credentials: EfiCredentials,
) => EfiBilletClient;

export const EFI_BILLET_CLIENT_FACTORY = Symbol('EFI_BILLET_CLIENT_FACTORY');

export const defaultEfiBilletClientFactory: EfiBilletClientFactory = (
  credentials,
) => new EfiBilletClient(credentials);

/** What the company pastes from its Efí account (API → Aplicações). */
export interface EfiAccountInput {
  clientId: string;
  clientSecret: string;
  /** The application's .p12, in base64 (a `data:` prefix is accepted). */
  certificate: string;
  pixKey: string;
}

/** Stored encrypted, as JSON, for an Efí account. */
interface EfiSecrets {
  clientId: string;
  clientSecret: string;
  certificate: string;
  pixKey: string;
}

export interface PixAccountView {
  connected: boolean;
  environment: ExecutionEnvironment;
  provider: PixProvider | null;
  /** The webhook that marks charges as paid is registered in the provider's account. */
  webhookReady: boolean;
  /** The last 4 characters of the App ID (Woovi) or the client id (Efí), to tell accounts apart. */
  appIdHint: string | null;
  /** Efí: the Pix key the charges are made to. */
  pixKey: string | null;
  updatedAt: string | null;
}

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

function appIdError(error: unknown): unknown {
  if (
    error instanceof HttpException &&
    error.getStatus() === 502 &&
    /\((401|403)\)/.test(error.message)
  )
    return new BadRequestException({
      code: 'WOOVI_APP_ID_INVALID',
      message:
        'Woovi rejected the App ID. Check it, the environment (sandbox or production) and that it has API and webhook access.',
    });
  return error;
}

/**
 * Settings → Recebimento por Pix: the company's own Woovi or Efí account. Charges go straight to it;
 * credentials are kept encrypted, and a webhook with a fresh token tells us when a charge is paid.
 */
@Injectable()
export class PixAccountService {
  private readonly logger = new Logger(PixAccountService.name);

  constructor(
    private readonly repo: ReceivablesRepository,
    private readonly cipher: SecretsCipherService,
    private readonly config: ConfigService,
    @Optional()
    @Inject(WOOVI_CLIENT_FACTORY)
    private readonly clientFactory?: WooviClientFactory,
    @Optional()
    @Inject(EFI_ACCOUNT_CLIENT_FACTORY)
    private readonly efiFactory: EfiClientFactory = defaultEfiClientFactory,
    @Optional()
    @Inject(EFI_BILLET_CLIENT_FACTORY)
    private readonly billetFactory: EfiBilletClientFactory = defaultEfiBilletClientFactory,
  ) {}

  private factory(): WooviClientFactory {
    return this.clientFactory ?? defaultWooviClientFactory;
  }

  async view(
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<PixAccountView> {
    return this.toView(
      await this.repo.pixAccount(tenantId, environment),
      environment,
    );
  }

  /** Validates the App ID with Woovi, saves it and (re)registers our webhook in that account. */
  async connect(
    tenantId: string,
    environment: ExecutionEnvironment,
    rawAppId: string,
  ): Promise<PixAccountView> {
    const appId = rawAppId.trim();
    if (appId.length < 20 || /\s/.test(appId))
      throw new BadRequestException({
        code: 'WOOVI_APP_ID_INVALID',
        message: 'Paste the whole App ID from Woovi (API/Plugins → App ID)',
      });
    const base = this.baseUrl('woovi-pix');
    const client = this.factory()(appId, environment);
    const previous = await this.repo.pixAccount(tenantId, environment);
    // The account id is part of the webhook URL, so the row is saved before the webhook exists.
    const token = randomBytes(36).toString('base64url');
    try {
      await client.listWebhooks(`${base}/probe`);
    } catch (error) {
      throw appIdError(error);
    }
    const saved = await this.repo.savePixAccount({
      tenantId,
      environment,
      provider: 'woovi',
      appIdEncrypted: this.cipher.encrypt(appId),
      webhookTokenHash: hashToken(token),
      webhookReady: false,
    });
    const url = `${base}/${saved.id}`;
    let ready = false;
    try {
      for (const webhook of await client.listWebhooks(url))
        await client.deleteWebhook(webhook.id);
      await client.createWebhook({
        name: WEBHOOK_NAME,
        event: PIX_PAID_EVENT,
        url,
        authorization: token,
      });
      ready = true;
    } catch (error) {
      this.logger.warn({
        event: 'pix_account_webhook_failed',
        tenantId,
        environment,
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
    const account = ready
      ? await this.repo.savePixAccount({
          tenantId,
          environment,
          provider: 'woovi',
          appIdEncrypted: saved.appIdEncrypted,
          webhookTokenHash: saved.webhookTokenHash,
          webhookReady: true,
        })
      : saved;
    // Another account was connected before: its webhook would keep calling with an old token.
    if (
      previous &&
      (previous.provider !== 'woovi' ||
        this.hintOf(previous, Infinity) !== appId)
    )
      await this.dropWebhook(previous);
    return this.toView(account, environment);
  }

  /**
   * Validates the Efí credentials (certificate and token), saves them encrypted and points the Pix
   * key's notifications to us, with a fresh secret token in the URL (Efí skips mTLS towards us).
   */
  async connectEfi(
    tenantId: string,
    environment: ExecutionEnvironment,
    input: EfiAccountInput,
  ): Promise<PixAccountView> {
    const secrets = this.cleanEfi(input);
    const base = this.baseUrl('efi-pix-account');
    const client = this.efiClient(secrets, environment);
    await client.accessToken();
    const previous = await this.repo.pixAccount(tenantId, environment);
    const token = randomBytes(36).toString('base64url');
    const saved = await this.repo.savePixAccount({
      tenantId,
      environment,
      provider: 'efi',
      appIdEncrypted: this.cipher.encrypt(JSON.stringify(secrets)),
      webhookTokenHash: hashToken(token),
      webhookReady: false,
    });
    let ready = false;
    try {
      // Efí appends "/pix" to the URL: the query string keeps it out of the path.
      await client.setWebhook(
        secrets.pixKey,
        `${base}/${saved.id}/${token}?ignorar=`,
      );
      ready = true;
    } catch (error) {
      this.logger.warn({
        event: 'pix_account_webhook_failed',
        tenantId,
        environment,
        provider: 'efi',
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
    const account = ready
      ? await this.repo.savePixAccount({
          tenantId,
          environment,
          provider: 'efi',
          appIdEncrypted: saved.appIdEncrypted,
          webhookTokenHash: saved.webhookTokenHash,
          webhookReady: true,
        })
      : saved;
    if (
      previous &&
      (previous.provider !== 'efi' ||
        this.efiSecretsOf(previous)?.pixKey !== secrets.pixKey)
    )
      await this.dropWebhook(previous);
    return this.toView(account, environment);
  }

  async disconnect(
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<void> {
    const account = await this.repo.pixAccount(tenantId, environment);
    if (!account)
      throw new NotFoundException({
        code: 'PIX_ACCOUNT_NOT_FOUND',
        message: 'No Pix account is connected',
      });
    await this.dropWebhook(account);
    await this.repo.deletePixAccount(tenantId, environment);
  }

  /** The charge API of the company's account (Woovi or Efí), or null when none is connected. */
  async clientFor(
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<PixGateway | null> {
    const account = await this.repo.pixAccount(tenantId, environment);
    return account ? this.clientOf(account) : null;
  }

  clientOf(account: PixAccount): PixGateway {
    if (account.provider === 'efi') {
      const secrets = this.efiSecretsOf(account);
      if (!secrets)
        throw new BadRequestException({
          code: 'PIX_ACCOUNT_UNREADABLE',
          message: 'Connect the Efí account again in Settings',
        });
      return efiGateway(
        this.efiClient(secrets, account.environment),
        secrets.pixKey,
      );
    }
    return wooviGateway(
      this.factory()(this.appIdOf(account), account.environment),
    );
  }

  /**
   * The boleto API of the company's Efí account; null when no account is connected. Woovi has no
   * boleto here, so a Woovi account answers 409 BOLETO_NEEDS_EFI.
   */
  async billetClientFor(
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<EfiBilletClient | null> {
    const account = await this.repo.pixAccount(tenantId, environment);
    if (!account) return null;
    if (account.provider !== 'efi')
      throw new ConflictException({
        code: 'BOLETO_NEEDS_EFI',
        message:
          'Boletos need an Efí account in Settings → Recebimento por Pix',
      });
    const secrets = this.efiSecretsOf(account);
    if (!secrets)
      throw new BadRequestException({
        code: 'PIX_ACCOUNT_UNREADABLE',
        message: 'Connect the Efí account again in Settings',
      });
    return this.billetFactory(this.credentialsOf(secrets, environment));
  }

  /** Where Efí tells us a boleto changed: `null` without a public https URL (Efí needs https). */
  billetNoticeUrl(customUuid: string, token: string): string | null {
    const base = this.optionalBaseUrl('efi-billet');
    return base?.startsWith('https://')
      ? `${base}/${customUuid}/${token}`
      : null;
  }

  private credentialsOf(
    secrets: EfiSecrets,
    environment: ExecutionEnvironment,
  ): EfiCredentials {
    return {
      sandbox: environment === 'test',
      clientId: secrets.clientId,
      clientSecret: secrets.clientSecret,
      certificate: Buffer.from(secrets.certificate, 'base64'),
    };
  }

  private efiClient(
    secrets: EfiSecrets,
    environment: ExecutionEnvironment,
  ): EfiPixClient {
    return this.efiFactory(this.credentialsOf(secrets, environment));
  }

  private cleanEfi(input: EfiAccountInput): EfiSecrets {
    const clientId = input.clientId.trim();
    const clientSecret = input.clientSecret.trim();
    if (!clientId || !clientSecret || /\s/.test(clientId + clientSecret))
      throw new BadRequestException({
        code: 'EFI_CREDENTIALS_INVALID',
        message:
          'Paste the Client ID and the Client Secret of the Efí application',
      });
    const key = normalizePixKey(input.pixKey);
    if (!key)
      throw new BadRequestException({
        code: 'PIX_KEY_INVALID',
        message: 'Use a CPF, CNPJ, e-mail, phone (+55...) or random Pix key',
      });
    const certificate = input.certificate
      .replace(/^data:[^,]*,/, '')
      .replace(/\s/g, '');
    const der = Buffer.from(certificate, 'base64');
    if (!der.length)
      throw new BadRequestException({
        code: 'EFI_CERTIFICATE_INVALID',
        message: 'Send the .p12 certificate of the Efí application',
      });
    assertEfiCertificate(der);
    return {
      clientId,
      clientSecret,
      certificate: der.toString('base64'),
      pixKey: key.key,
    };
  }

  private efiSecretsOf(account: PixAccount): EfiSecrets | null {
    if (account.provider !== 'efi') return null;
    try {
      const parsed = JSON.parse(
        this.cipher.decrypt(account.appIdEncrypted),
      ) as Partial<EfiSecrets>;
      return parsed.clientId &&
        parsed.clientSecret &&
        parsed.certificate &&
        parsed.pixKey
        ? (parsed as EfiSecrets)
        : null;
    } catch {
      return null;
    }
  }

  /** The App ID's (or Efí client id's) last `size` characters, or null when unreadable. */
  private hintOf(account: PixAccount, size: number): string | null {
    try {
      const appId =
        account.provider === 'efi'
          ? (this.efiSecretsOf(account)?.clientId ?? null)
          : this.appIdOf(account);
      if (appId === null) return null;
      return Number.isFinite(size) ? appId.slice(-size) : appId;
    } catch {
      return null;
    }
  }

  private appIdOf(account: PixAccount): string {
    return this.cipher.decrypt(account.appIdEncrypted);
  }

  /** Best effort: the account is being replaced or removed either way. */
  private async dropWebhook(account: PixAccount): Promise<void> {
    try {
      if (account.provider === 'efi') {
        const base = this.optionalBaseUrl('efi-pix-account');
        const secrets = this.efiSecretsOf(account);
        if (!base || !secrets) return;
        const client = this.efiClient(secrets, account.environment);
        // Only our own notice: the key may be used by another system of the company.
        const url = await client.getWebhook(secrets.pixKey);
        if (url?.startsWith(`${base}/${account.id}/`))
          await client.deleteWebhook(secrets.pixKey);
        return;
      }
      const base = this.optionalBaseUrl('woovi-pix');
      if (!base) return;
      const url = `${base}/${account.id}`;
      const client = this.factory()(this.appIdOf(account), account.environment);
      for (const webhook of await client.listWebhooks(url))
        await client.deleteWebhook(webhook.id);
    } catch (error) {
      this.logger.warn({
        event: 'pix_account_webhook_cleanup_failed',
        tenantId: account.tenantId,
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  private optionalBaseUrl(
    path: 'woovi-pix' | 'efi-pix-account' | 'efi-billet',
  ): string | null {
    const app = this.config.get<AppConfig>('app');
    if (!app?.publicApiUrl) return null;
    return `${app.publicApiUrl.replace(/\/+$/, '')}/${app.apiPrefix}/webhooks/${path}`;
  }

  private baseUrl(path: 'woovi-pix' | 'efi-pix-account'): string {
    const base = this.optionalBaseUrl(path);
    if (!base)
      throw new BadRequestException({
        code: 'PUBLIC_API_URL_MISSING',
        message: 'PUBLIC_API_URL is required to receive Pix payments',
      });
    return base;
  }

  private toView(
    account: PixAccount | null,
    environment: ExecutionEnvironment,
  ): PixAccountView {
    if (!account)
      return {
        connected: false,
        environment,
        provider: null,
        webhookReady: false,
        appIdHint: null,
        pixKey: null,
        updatedAt: null,
      };
    const hint = this.hintOf(account, 4);
    return {
      connected: true,
      environment,
      provider: account.provider,
      webhookReady: account.webhookReady,
      appIdHint: hint,
      pixKey: this.efiSecretsOf(account)?.pixKey ?? null,
      updatedAt: account.updatedAt.toISOString(),
    };
  }
}
