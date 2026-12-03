import { BadGatewayException } from '@nestjs/common';
import type { WooviWebhook } from '@/infra/external/woovi/woovi.client';
import { WOOVI_WEBHOOK_EVENTS } from '@/modules/billing/domain/woovi-webhook-events';
import { WooviSetupService } from './woovi-setup.service';

const URL = 'https://api.test/v1/webhooks/woovi';

function build(
  opts: {
    appId?: string;
    existing?: WooviWebhook[];
    rejectEvent?: string;
    unauthorized?: boolean;
  } = {},
) {
  let tokenSource: 'panel' | 'none' = 'none';
  const registered: WooviWebhook[] = [...(opts.existing ?? [])];
  const client = {
    listWebhooks: jest.fn(async (url: string) => {
      if (opts.unauthorized)
        throw new BadGatewayException({
          code: 'PIX_PROVIDER_ERROR',
          message: 'Woovi request failed (401)',
        });
      return registered.filter((w) => w.url === url);
    }),
    deleteWebhook: jest.fn(async (id: string) => {
      registered.splice(
        registered.findIndex((w) => w.id === id),
        1,
      );
    }),
    createWebhook: jest.fn(
      async (input: { event: string; url: string; authorization: string }) => {
        if (input.event === opts.rejectEvent)
          throw new Error('Woovi: evento inválido');
        registered.push({
          id: `wh-${registered.length + 1}`,
          event: input.event,
          url: input.url,
          isActive: true,
        });
      },
    ),
  };
  const settings = {
    wooviConfig: () => ({ appId: opts.appId ?? 'app-1' }),
    view: () => ({ woovi: { webhookToken: { source: tokenSource } } }),
    save: jest.fn(async () => {
      tokenSource = 'panel';
    }),
  };
  const urls = { wooviWebhookUrl: () => URL };
  const service = new WooviSetupService(
    settings as never,
    urls as never,
    () => client as never,
  );
  return { service, client, settings };
}

describe('WooviSetupService', () => {
  it('registers one webhook per event with a new token, saved encrypted by the settings', async () => {
    const f = build({
      existing: [
        {
          id: 'old',
          event: 'OPENPIX:CHARGE_COMPLETED',
          url: URL,
          isActive: true,
        },
        {
          id: 'other',
          event: 'OPENPIX:CHARGE_COMPLETED',
          url: 'https://x',
          isActive: true,
        },
      ],
    });
    const result = await f.service.provision('admin@example.com');

    const token = (
      f.settings.save.mock.calls[0] as unknown as [
        { wooviWebhookToken: string },
      ]
    )[0].wooviWebhookToken;
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(f.client.deleteWebhook).toHaveBeenCalledWith('old');
    expect(f.client.deleteWebhook).not.toHaveBeenCalledWith('other');
    expect(f.client.createWebhook).toHaveBeenCalledTimes(
      WOOVI_WEBHOOK_EVENTS.length,
    );
    for (const [input] of f.client.createWebhook.mock.calls)
      expect(input).toMatchObject({ url: URL, authorization: token });
    expect(result.ready).toBe(true);
    expect(JSON.stringify(result)).not.toContain(token);
  });

  it('reports the event Woovi refused and keeps the others', async () => {
    const f = build({ rejectEvent: 'OPENPIX:SUBSCRIPTION_CANCELLED' });
    const result = await f.service.provision(null);
    const refused = result.events.find(
      (e) => e.event === 'OPENPIX:SUBSCRIPTION_CANCELLED',
    );
    expect(refused).toMatchObject({
      registered: false,
      error: expect.any(String),
    });
    expect(result.events.filter((e) => e.active)).toHaveLength(
      WOOVI_WEBHOOK_EVENTS.length - 1,
    );
    expect(result.ready).toBe(false);
  });

  it('check only reads', async () => {
    const f = build();
    const result = await f.service.check();
    expect(result.events.every((e) => !e.registered)).toBe(true);
    expect(f.client.createWebhook).not.toHaveBeenCalled();
    expect(f.settings.save).not.toHaveBeenCalled();
  });

  it('asks for the App ID first, and calls a rejected one invalid', async () => {
    await expect(build({ appId: '' }).service.check()).rejects.toMatchObject({
      response: { code: 'WOOVI_APP_ID_MISSING' },
    });
    await expect(
      build({ unauthorized: true }).service.validateAppId('bad'),
    ).rejects.toMatchObject({ response: { code: 'WOOVI_APP_ID_INVALID' } });
  });
});
