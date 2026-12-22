import { createHmac } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import {
  OnlineStoreClient,
  OnlineStoreRepository,
  type CatalogProduct,
  type MappedOrder,
  type OnlineOrder,
  type OnlineStoreConnection,
  type OnlineStoreScope,
} from '../domain/online-order';
import { OnlineStoreService } from './online-store.service';

const scope: OnlineStoreScope = { tenantId: 't1', environment: 'test' };
const connection: OnlineStoreConnection = {
  id: 'c1',
  tenantId: 't1',
  environment: 'test',
  companyId: 'co',
  platform: 'nuvemshop',
  publicId: 'public-abcdefghij',
  storeId: '123',
  lastEventAt: null,
  createdAt: new Date(),
};

class FakeRepo extends OnlineStoreRepository {
  saved: MappedOrder[] = [];
  connections() {
    return Promise.resolve([connection]);
  }
  companyBelongs(_s: OnlineStoreScope, id: string) {
    return Promise.resolve(id === 'co');
  }
  saveConnection() {
    return Promise.resolve(connection);
  }
  deleteConnection() {
    return Promise.resolve(true);
  }
  byPublicId(id: string) {
    return Promise.resolve(
      id === connection.publicId
        ? {
            ...connection,
            accessTokenEnc: 'enc:token',
            appSecretEnc: 'enc:secret-xyz',
          }
        : null,
    );
  }
  catalog(): Promise<CatalogProduct[]> {
    return Promise.resolve([]);
  }
  saveOrder(_c: OnlineStoreConnection, order: MappedOrder) {
    this.saved.push(order);
    return Promise.resolve(true);
  }
  orders() {
    return Promise.resolve([] as OnlineOrder[]);
  }
  order() {
    return Promise.resolve(null);
  }
  setStatus() {
    return Promise.resolve(null);
  }
  markInvoiced() {
    return Promise.resolve(null);
  }
  note() {
    return Promise.resolve(null);
  }
}

class FakeClient extends OnlineStoreClient {
  calls: string[][] = [];
  answer: unknown = {
    id: 456,
    number: 7,
    contact_name: 'Ana',
    products: [{ name: 'Caneca', price: '10', quantity: 1 }],
    total: '10',
  };
  order(storeId: string, token: string, orderId: string) {
    this.calls.push([storeId, token, orderId]);
    if (this.answer instanceof Error) return Promise.reject(this.answer);
    return Promise.resolve(this.answer);
  }
}

const cipher = {
  encrypt: (text: string) => `enc:${text}`,
  decrypt: (text: string) => text.replace(/^enc:/, ''),
} as unknown as SecretsCipherService;
const config = {
  get: () => 'https://api.example.com/some/path',
} as unknown as ConfigService;
const sign = (body: Buffer, secret = 'secret-xyz') =>
  createHmac('sha256', secret).update(body).digest('hex');
const event = (over: Record<string, unknown> = {}) =>
  Buffer.from(
    JSON.stringify({ store_id: 123, event: 'order/paid', id: 456, ...over }),
  );

describe('OnlineStoreService', () => {
  let repo: FakeRepo;
  let client: FakeClient;
  let service: OnlineStoreService;

  beforeEach(() => {
    repo = new FakeRepo();
    client = new FakeClient();
    service = new OnlineStoreService(repo, client, cipher, config);
  });

  it('gives the webhook address on the API origin', async () => {
    const [view] = await service.connections(scope);
    expect(view.webhookUrl).toBe(
      'https://api.example.com/v1/online-stores/inbound/public-abcdefghij',
    );
  });

  it('saves a paid order read from the store, once the signature checks', async () => {
    const body = event();
    await expect(
      service.receive(connection.publicId, body, sign(body)),
    ).resolves.toEqual({ saved: true });
    expect(client.calls).toEqual([['123', 'token', '456']]);
    expect(repo.saved[0]).toMatchObject({
      externalId: '456',
      externalNumber: '7',
      totalCents: 1000,
    });
  });

  it('refuses a bad signature or an unknown address the same way', async () => {
    const body = event();
    await expect(
      service.receive(connection.publicId, body, sign(body, 'wrong')),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      service.receive('unknown-address', body, sign(body)),
    ).rejects.toMatchObject({ status: 401 });
    expect(client.calls).toEqual([]);
  });

  it('ignores other events and other stores', async () => {
    for (const body of [
      event({ event: 'order/created' }),
      event({ store_id: 999 }),
    ])
      await expect(
        service.receive(connection.publicId, body, sign(body)),
      ).resolves.toEqual({ saved: false });
    expect(client.calls).toEqual([]);
  });

  it('asks the store to send again when its API fails', async () => {
    client.answer = new Error('down');
    const body = event();
    await expect(
      service.receive(connection.publicId, body, sign(body)),
    ).rejects.toMatchObject({ status: 503 });
    expect(repo.saved).toEqual([]);
  });
});
