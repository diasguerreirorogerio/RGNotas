import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '@/infra/config/configuration.types';
import { WooviClient } from '@/infra/external/woovi/woovi.client';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import { ReceivablesRepository, type PixAccount } from '../domain/receivable';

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

export interface PixAccountView {
  connected: boolean;
  environment: ExecutionEnvironment;
  /** The webhook that marks charges as paid is registered in the Woovi account. */
  webhookReady: boolean;
  /** The App ID's last 4 characters, to tell accounts apart. */
  appIdHint: string | null;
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
 * Settings → Recebimento por Pix: the company's own Woovi account. Charges go straight to it; the
 * App ID is kept encrypted, and a webhook with a fresh token tells us when a charge is paid.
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
    const base = this.baseUrl();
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
          appIdEncrypted: saved.appIdEncrypted,
          webhookTokenHash: saved.webhookTokenHash,
          webhookReady: true,
        })
      : saved;
    // Another Woovi account was connected before: its webhook would keep calling with an old token.
    if (previous && this.hintOf(previous, Infinity) !== appId)
      await this.dropWebhook(previous, url);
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
        message: 'No Woovi account is connected',
      });
    const base = this.optionalBaseUrl();
    if (base) await this.dropWebhook(account, `${base}/${account.id}`);
    await this.repo.deletePixAccount(tenantId, environment);
  }

  /** The Woovi client of the company's account, or null when none is connected. */
  async clientFor(
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<WooviClient | null> {
    const account = await this.repo.pixAccount(tenantId, environment);
    return account ? this.clientOf(account) : null;
  }

  clientOf(account: PixAccount): WooviClient {
    return this.factory()(this.appIdOf(account), account.environment);
  }

  /** The App ID's last `size` characters, or null when it cannot be decrypted. */
  private hintOf(account: PixAccount, size: number): string | null {
    try {
      const appId = this.appIdOf(account);
      return Number.isFinite(size) ? appId.slice(-size) : appId;
    } catch {
      return null;
    }
  }

  private appIdOf(account: PixAccount): string {
    return this.cipher.decrypt(account.appIdEncrypted);
  }

  /** Best effort: the account is being replaced or removed either way. */
  private async dropWebhook(account: PixAccount, url: string): Promise<void> {
    try {
      const client = this.clientOf(account);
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

  private optionalBaseUrl(): string | null {
    const app = this.config.get<AppConfig>('app');
    if (!app?.publicApiUrl) return null;
    return `${app.publicApiUrl.replace(/\/+$/, '')}/${app.apiPrefix}/webhooks/woovi-pix`;
  }

  private baseUrl(): string {
    const base = this.optionalBaseUrl();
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
        webhookReady: false,
        appIdHint: null,
        updatedAt: null,
      };
    const hint = this.hintOf(account, 4);
    return {
      connected: true,
      environment,
      webhookReady: account.webhookReady,
      appIdHint: hint,
      updatedAt: account.updatedAt.toISOString(),
    };
  }
}
