import type { ConfigService } from '@nestjs/config';
import { BadGatewayException } from '@nestjs/common';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import type { WooviClient } from '@/infra/external/woovi/woovi.client';
import {
  MemoryReceivablesRepository,
  fakeWoovi,
} from '../testing/memory-receivables';
import { PixAccountService, hashToken } from './pix-account.service';

const KEY = Buffer.alloc(32, 7).toString('base64');
const cipher = () =>
  new SecretsCipherService({
    getOrThrow: () => ({ secretsEncryptionKey: KEY }),
  } as unknown as ConstructorParameters<typeof SecretsCipherService>[0]);

const TENANT = '11111111-1111-4111-8111-111111111111';
const APP_ID = 'Q2xpZW50X0lkXzEyMzQ1Njc4OTA=';

function setup(publicApiUrl: string | null = 'https://api.example.com') {
  const repo = new MemoryReceivablesRepository();
  const woovi = fakeWoovi();
  const factory = jest.fn(() => woovi as unknown as WooviClient);
  const config = {
    get: () => ({ publicApiUrl, apiPrefix: 'v1' }),
  } as unknown as ConfigService;
  const service = new PixAccountService(repo, cipher(), config, factory);
  return { repo, woovi, factory, service };
}

describe('PixAccountService', () => {
  it('saves the App ID encrypted and registers the paid webhook with a token kept only as a hash', async () => {
    const { repo, woovi, factory, service } = setup();
    const view = await service.connect(TENANT, 'test', `  ${APP_ID}  `);
    expect(factory).toHaveBeenCalledWith(APP_ID, 'test');
    const account = repo.accounts[0];
    expect(account.appIdEncrypted).not.toContain(APP_ID);
    expect(view).toMatchObject({
      connected: true,
      webhookReady: true,
      appIdHint: 'OTA=',
      environment: 'test',
    });
    const webhook = (woovi.createWebhook.mock.calls as unknown[][])[0][0] as {
      url: string;
      event: string;
      authorization: string;
    };
    expect(webhook).toMatchObject({
      url: `https://api.example.com/v1/webhooks/woovi-pix/${account.id}`,
      event: 'OPENPIX:CHARGE_COMPLETED',
    });
    expect(account.webhookTokenHash).toBe(hashToken(webhook.authorization));
    expect(JSON.stringify(view)).not.toContain(APP_ID);
  });

  it('says when Woovi refuses the App ID, and saves nothing', async () => {
    const { repo, woovi, service } = setup();
    woovi.listWebhooks.mockRejectedValueOnce(
      new BadGatewayException({ message: 'Woovi request failed (401)' }),
    );
    await expect(service.connect(TENANT, 'test', APP_ID)).rejects.toMatchObject(
      {
        response: { code: 'WOOVI_APP_ID_INVALID' },
      },
    );
    await expect(
      service.connect(TENANT, 'test', 'short'),
    ).rejects.toMatchObject({
      response: { code: 'WOOVI_APP_ID_INVALID' },
    });
    expect(repo.accounts).toHaveLength(0);
  });

  it('needs PUBLIC_API_URL to receive the payment notices', async () => {
    const { service } = setup(null);
    await expect(service.connect(TENANT, 'test', APP_ID)).rejects.toMatchObject(
      {
        response: { code: 'PUBLIC_API_URL_MISSING' },
      },
    );
  });

  it('keeps the account when the webhook cannot be registered, flagged as not ready', async () => {
    const { woovi, service } = setup();
    woovi.createWebhook.mockRejectedValueOnce(new Error('no permission'));
    await expect(
      service.connect(TENANT, 'live', APP_ID),
    ).resolves.toMatchObject({
      connected: true,
      webhookReady: false,
    });
  });

  it('disconnects, removing our webhook from the Woovi account', async () => {
    const { repo, woovi, service } = setup();
    await service.connect(TENANT, 'test', APP_ID);
    woovi.listWebhooks.mockResolvedValueOnce([
      {
        id: 'wh_1',
        event: 'OPENPIX:CHARGE_COMPLETED',
        url: 'x',
        isActive: true,
      },
    ]);
    await service.disconnect(TENANT, 'test');
    expect(woovi.deleteWebhook).toHaveBeenCalledWith('wh_1');
    expect(repo.accounts).toHaveLength(0);
    await expect(service.view(TENANT, 'test')).resolves.toMatchObject({
      connected: false,
    });
    await expect(service.disconnect(TENANT, 'test')).rejects.toMatchObject({
      response: { code: 'PIX_ACCOUNT_NOT_FOUND' },
    });
  });
});
