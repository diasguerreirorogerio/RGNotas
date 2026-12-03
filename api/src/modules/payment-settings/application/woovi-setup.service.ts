import { randomBytes } from 'node:crypto';
import { BadRequestException, HttpException } from '@nestjs/common';
import { WooviClient } from '@/infra/external/woovi/woovi.client';
import { WOOVI_WEBHOOK_EVENTS } from '@/modules/billing/domain/woovi-webhook-events';
import { PaymentSettingsService } from './payment-settings.service';
import { StripeSetupService } from './stripe-setup.service';

export type WooviEventStatus = {
  event: string;
  /** A webhook for this event exists at our URL. */
  registered: boolean;
  active: boolean;
  /** Why Woovi refused to register it, on the last setup. */
  error?: string;
};

export type WooviCheckResult = {
  url: string;
  tokenSaved: boolean;
  events: WooviEventStatus[];
  /** Every event has an active webhook and the token is saved. */
  ready: boolean;
};

const WEBHOOK_NAME = 'Pagamentos (Pix)';

/** Woovi needs the App ID before anything: say so with the page's own words. */
const appIdMissing = () =>
  new BadRequestException({
    code: 'WOOVI_APP_ID_MISSING',
    message: 'Save the Woovi App ID first',
  });

/** Woovi answered 401 or 403: the App ID is wrong or lacks the webhook permission. */
function asAppIdError(error: unknown): unknown {
  if (
    error instanceof HttpException &&
    error.getStatus() === 502 &&
    /\((401|403)\)/.test(error.message)
  )
    return new BadRequestException({
      code: 'WOOVI_APP_ID_INVALID',
      message:
        'Woovi rejected the App ID. Check it and that it has API and webhook access.',
    });
  return error;
}

/**
 * Registers the Woovi webhooks from Admin → Cobrança: one per event the payments service acts
 * on, all at `PUBLIC_API_URL`/v1/webhooks/woovi, with a fresh token saved encrypted.
 */
export class WooviSetupService {
  constructor(
    private readonly settings: PaymentSettingsService,
    private readonly urls: StripeSetupService,
    private readonly clientFor: (appId: string) => WooviClient = (appId) =>
      new WooviClient({ ...settings.wooviConfig(), appId }),
  ) {}

  /** Asks Woovi whether an App ID works before it is saved. */
  async validateAppId(appId: string): Promise<void> {
    try {
      await this.clientFor(appId).listWebhooks(this.url());
    } catch (error) {
      throw asAppIdError(error);
    }
  }

  /** Read-only: which events already have a webhook at our URL. */
  async check(): Promise<WooviCheckResult> {
    const url = this.url();
    const existing = await this.list(this.client(), url);
    return this.result(url, existing);
  }

  /** Idempotent: replaces our webhooks with new ones carrying a new token. */
  async provision(updatedByEmail: string | null): Promise<WooviCheckResult> {
    const url = this.url();
    const client = this.client();
    const existing = await this.list(client, url);
    const token = randomBytes(36).toString('base64url');
    await this.settings.save({ wooviWebhookToken: token }, updatedByEmail);
    for (const webhook of existing) await client.deleteWebhook(webhook.id);
    const errors = new Map<string, string>();
    for (const event of WOOVI_WEBHOOK_EVENTS) {
      try {
        await client.createWebhook({
          name: WEBHOOK_NAME,
          event,
          url,
          authorization: token,
        });
      } catch (error) {
        errors.set(event, error instanceof Error ? error.message : 'failed');
      }
    }
    const result = this.result(url, await this.list(client, url));
    for (const status of result.events) {
      const error = errors.get(status.event);
      if (error) status.error = error;
    }
    return result;
  }

  private url(): string {
    const url = this.urls.wooviWebhookUrl();
    if (!url)
      throw new BadRequestException({
        code: 'PUBLIC_API_URL_MISSING',
        message: 'PUBLIC_API_URL is required to register the Woovi webhook',
      });
    return url;
  }

  private client(): WooviClient {
    const { appId } = this.settings.wooviConfig();
    if (!appId) throw appIdMissing();
    return this.clientFor(appId);
  }

  private async list(client: WooviClient, url: string) {
    try {
      return await client.listWebhooks(url);
    } catch (error) {
      throw asAppIdError(error);
    }
  }

  private result(
    url: string,
    existing: Awaited<ReturnType<WooviClient['listWebhooks']>>,
  ): WooviCheckResult {
    const events = WOOVI_WEBHOOK_EVENTS.map((event) => {
      const found = existing.filter((w) => w.event === event);
      return {
        event,
        registered: found.length > 0,
        active: found.some((w) => w.isActive),
      };
    });
    const tokenSaved =
      this.settings.view().woovi.webhookToken.source !== 'none';
    return {
      url,
      tokenSaved,
      events,
      ready: tokenSaved && events.every((e) => e.active),
    };
  }
}
