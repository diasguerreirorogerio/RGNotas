import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EmailService } from '@/modules/email/application/email.service';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import type {
  EfiCredentials,
  EfiPixClient,
} from '@/infra/external/efi/efi-pix.client';
import type { WooviClient } from '@/infra/external/woovi/woovi.client';
import type { BillableDocument } from '../domain/receivable';
import {
  MemoryDocuments,
  MemoryReceivablesRepository,
  fakeWoovi,
} from '../testing/memory-receivables';
import { PixAccountService, hashToken } from './pix-account.service';
import { PixChargeService } from './pix-charge.service';
import { correlationIdOfEfiTxid, efiTxidOf } from './pix-gateway';

const BAD_CERT = Buffer.from('not a p12');
jest.mock('@/infra/external/efi/efi-pix.client', () => ({
  ...jest.requireActual<Record<string, unknown>>(
    '@/infra/external/efi/efi-pix.client',
  ),
  assertEfiCertificate: jest.fn((der: Buffer) => {
    if (der.equals(BAD_CERT))
      throw new BadRequestException({ code: 'EFI_CERTIFICATE_INVALID' });
  }),
}));

const KEY = Buffer.alloc(32, 7).toString('base64');
const cipher = () =>
  new SecretsCipherService({
    getOrThrow: () => ({ secretsEncryptionKey: KEY }),
  } as unknown as ConstructorParameters<typeof SecretsCipherService>[0]);

const TENANT = '11111111-1111-4111-8111-111111111111';
const DOC = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-10T15:00:00Z');
const CERT = Buffer.from('fake-p12-bytes').toString('base64');
const INPUT = {
  clientId: 'Client_Id_abc1234',
  clientSecret: 'Client_Secret_xyz9876',
  certificate: `data:application/x-pkcs12;base64,${CERT}`,
  pixKey: ' 12.345.678/0001-95 ',
};

function fakeEfi() {
  const charges = new Map<
    string,
    { status: string; paidCents: number; paidAt: Date | null }
  >();
  let webhook: string | null = null;
  return {
    charges,
    webhookUrl: () => webhook,
    accessToken: jest.fn().mockResolvedValue('token'),
    setWebhook: jest.fn((_key: string, url: string) => {
      webhook = url;
      return Promise.resolve();
    }),
    getWebhook: jest.fn(() => Promise.resolve(webhook)),
    deleteWebhook: jest.fn(() => {
      webhook = null;
      return Promise.resolve();
    }),
    createCharge: jest.fn((input: { txid: string; amountCents: number }) => {
      charges.set(input.txid, { status: 'ATIVA', paidCents: 0, paidAt: null });
      return Promise.resolve({
        txid: input.txid,
        brCode: `000201efi${input.txid}`,
        qrCodeImage: 'data:image/png;base64,AAA',
        paymentLinkUrl: 'https://pix.example/v/1',
      });
    }),
    getCharge: jest.fn((txid: string) =>
      Promise.resolve({
        txid,
        amountCents: 0,
        ...(charges.get(txid) ?? {
          status: 'ATIVA',
          paidCents: 0,
          paidAt: null,
        }),
      }),
    ),
    cancelCharge: jest.fn().mockResolvedValue(undefined),
  };
}

function setup(publicApiUrl: string | null = 'https://api.example.com') {
  const repo = new MemoryReceivablesRepository();
  const docs = new MemoryDocuments();
  const woovi = fakeWoovi();
  const efi = fakeEfi();
  const efiFactory = jest.fn(
    (_credentials: EfiCredentials) => efi as unknown as EfiPixClient,
  );
  const config = {
    get: () => ({ publicApiUrl, apiPrefix: 'v1' }),
  } as unknown as ConfigService;
  const accounts = new PixAccountService(
    repo,
    cipher(),
    config,
    () => woovi as unknown as WooviClient,
    efiFactory,
  );
  const service = new PixChargeService(repo, docs, accounts, {
    enqueueNotice: jest.fn().mockResolvedValue(undefined),
  } as unknown as EmailService);
  jest.spyOn(service, 'now').mockReturnValue(NOW);
  const doc: BillableDocument = {
    type: 'nfce',
    id: DOC,
    tenantId: TENANT,
    environment: 'test',
    companyId: '33333333-3333-4333-8333-333333333333',
    companyName: 'Padaria Boa',
    status: 'authorized',
    number: '12',
    totalCents: 4990,
    customer: { name: 'Maria Souza', taxId: '123.456.789-09', email: null },
  };
  docs.docs.push(doc);
  return { repo, woovi, efi, efiFactory, accounts, service };
}

describe('Efí txid', () => {
  it('maps the correlation id to a 32-character txid and back', () => {
    const id = 'nfcob-0f81b10e-7843-438a-9082-af10ec5f97fa';
    const txid = efiTxidOf(id);
    expect(txid).toMatch(/^[0-9a-f]{32}$/);
    expect(correlationIdOfEfiTxid(txid)).toBe(id);
    expect(correlationIdOfEfiTxid('plan123')).toBeNull();
    expect(correlationIdOfEfiTxid('Z'.repeat(32))).toBeNull();
  });
});

describe('PixAccountService with Efí', () => {
  it('checks the credentials, saves them encrypted and points the key notices to us', async () => {
    const { repo, efi, efiFactory, accounts } = setup();
    const view = await accounts.connectEfi(TENANT, 'test', INPUT);
    expect(efiFactory).toHaveBeenCalledWith({
      sandbox: true,
      clientId: INPUT.clientId,
      clientSecret: INPUT.clientSecret,
      certificate: Buffer.from('fake-p12-bytes'),
    });
    expect(efi.accessToken).toHaveBeenCalled();
    const account = repo.accounts[0];
    expect(account.provider).toBe('efi');
    expect(account.appIdEncrypted).not.toContain(INPUT.clientSecret);
    const [key, url] = efi.setWebhook.mock.calls[0];
    expect(key).toBe('12345678000195');
    const match = new RegExp(
      `^https://api\\.example\\.com/v1/webhooks/efi-pix-account/${account.id}/([\\w-]+)\\?ignorar=$`,
    ).exec(url);
    expect(match).not.toBeNull();
    expect(account.webhookTokenHash).toBe(hashToken(match![1]));
    expect(view).toEqual(
      expect.objectContaining({
        connected: true,
        provider: 'efi',
        webhookReady: true,
        appIdHint: '1234',
        pixKey: '12345678000195',
      }),
    );
    const shown = JSON.stringify(view);
    expect(shown).not.toContain(INPUT.clientSecret);
    expect(shown).not.toContain(CERT);
  });

  it('uses the real Efí API for live', async () => {
    const { efiFactory, accounts } = setup();
    await accounts.connectEfi(TENANT, 'live', INPUT);
    expect(efiFactory.mock.calls[0][0].sandbox).toBe(false);
  });

  it('refuses a bad key, a bad certificate or credentials Efí rejects, and saves nothing', async () => {
    const { repo, efi, accounts } = setup();
    await expect(
      accounts.connectEfi(TENANT, 'test', { ...INPUT, pixKey: 'nope' }),
    ).rejects.toMatchObject({ response: { code: 'PIX_KEY_INVALID' } });
    await expect(
      accounts.connectEfi(TENANT, 'test', {
        ...INPUT,
        certificate: BAD_CERT.toString('base64'),
      }),
    ).rejects.toMatchObject({ response: { code: 'EFI_CERTIFICATE_INVALID' } });
    await expect(
      accounts.connectEfi(TENANT, 'test', { ...INPUT, clientSecret: '  ' }),
    ).rejects.toMatchObject({ response: { code: 'EFI_CREDENTIALS_INVALID' } });
    efi.accessToken.mockRejectedValueOnce(
      new BadRequestException({ code: 'EFI_CREDENTIALS_INVALID' }),
    );
    await expect(
      accounts.connectEfi(TENANT, 'test', INPUT),
    ).rejects.toMatchObject({ response: { code: 'EFI_CREDENTIALS_INVALID' } });
    expect(repo.accounts).toHaveLength(0);
  });

  it('keeps the account when Efí does not take the webhook, saying it is not ready', async () => {
    const { efi, accounts } = setup();
    efi.setWebhook.mockRejectedValueOnce(new Error('Efí request failed (400)'));
    await expect(
      accounts.connectEfi(TENANT, 'test', INPUT),
    ).resolves.toMatchObject({ connected: true, webhookReady: false });
  });

  it('switching from Woovi removes the Woovi webhook, and disconnecting removes only our Efí notice', async () => {
    const { woovi, efi, accounts } = setup();
    await accounts.connect(TENANT, 'test', 'Q2xpZW50X0lkXzEyMzQ1Njc4OTA=');
    woovi.listWebhooks.mockResolvedValueOnce([{ id: 'wh-1' }]);
    await accounts.connectEfi(TENANT, 'test', INPUT);
    expect(woovi.deleteWebhook).toHaveBeenCalledWith('wh-1');
    await accounts.disconnect(TENANT, 'test');
    expect(efi.deleteWebhook).toHaveBeenCalledWith('12345678000195');
    await expect(accounts.view(TENANT, 'test')).resolves.toMatchObject({
      connected: false,
      provider: null,
    });

    await accounts.connectEfi(TENANT, 'test', INPUT);
    efi.deleteWebhook.mockClear();
    await efi.setWebhook('12345678000195', 'https://other.example/hook');
    await accounts.disconnect(TENANT, 'test');
    expect(efi.deleteWebhook).not.toHaveBeenCalled();
  });
});

describe('PixChargeService with Efí', () => {
  async function charged() {
    const ctx = setup();
    await ctx.accounts.connectEfi(TENANT, 'test', INPUT);
    const token = 'efi-token';
    ctx.repo.accounts[0].webhookTokenHash = hashToken(token);
    const { charge } = await ctx.service.create(DOC, TENANT, 'test', {});
    const txid = ctx.efi.createCharge.mock.calls[0][0].txid;
    return { ...ctx, token, charge, txid, accountId: ctx.repo.accounts[0].id };
  }

  it('creates the charge in the company Efí account, to its key, with the payer', async () => {
    const { efi, charge, txid } = await charged();
    expect(efi.createCharge.mock.calls[0][0]).toMatchObject({
      amountCents: 4990,
      pixKey: '12345678000195',
      description: 'NFC-e 12 - Padaria Boa',
      payer: { name: 'Maria Souza', taxId: '12345678909' },
    });
    expect(txid).toMatch(/^[0-9a-f]{32}$/);
    expect(charge.pix).toMatchObject({
      brCode: `000201efi${txid}`,
      qrCodeImage: 'data:image/png;base64,AAA',
      paymentLink: 'https://pix.example/v/1',
    });
  });

  it('marks it paid from the notice only after Efí confirms the full amount, once', async () => {
    const { service, efi, repo, token, txid, accountId } = await charged();
    const event = { pix: [{ txid }] };
    await expect(
      service.handleEfiWebhook(accountId, token, event),
    ).resolves.toEqual({ received: true, marked: 0 });
    efi.charges.set(txid, {
      status: 'CONCLUIDA',
      paidCents: 4000,
      paidAt: null,
    });
    await expect(
      service.handleEfiWebhook(accountId, token, event),
    ).resolves.toEqual({ received: true, marked: 0 });
    const paidAt = new Date('2026-12-10T16:00:00Z');
    efi.charges.set(txid, { status: 'CONCLUIDA', paidCents: 4990, paidAt });
    await expect(
      service.handleEfiWebhook(accountId, token, event),
    ).resolves.toEqual({ received: true, marked: 1 });
    expect(repo.rows[0]).toMatchObject({
      status: 'paid',
      paidAt,
      paidVia: 'pix',
    });
    await expect(
      service.handleEfiWebhook(accountId, token, event),
    ).resolves.toEqual({ received: true, marked: 0 });
  });

  it('refuses a wrong token, and the Woovi route for an Efí account', async () => {
    const { service, accountId, token } = await charged();
    await expect(
      service.handleEfiWebhook(accountId, 'nope', {}),
    ).rejects.toMatchObject({ response: { code: 'PIX_WEBHOOK_INVALID' } });
    await expect(
      service.handleWebhook(accountId, token, {}),
    ).rejects.toMatchObject({ response: { code: 'PIX_WEBHOOK_INVALID' } });
    await expect(
      service.handleEfiWebhook(accountId, token, {}),
    ).resolves.toEqual({ received: true, marked: 0 });
    await expect(
      service.handleEfiWebhook(accountId, token, {
        pix: [{ txid: 'outro-sistema' }],
      }),
    ).resolves.toEqual({ received: true, marked: 0 });
  });

  it('refreshes from Efí and cancels the charge there', async () => {
    const { service, efi, repo, txid } = await charged();
    efi.charges.set(txid, {
      status: 'CONCLUIDA',
      paidCents: 4990,
      paidAt: null,
    });
    await expect(service.get(DOC, TENANT, 'test', true)).resolves.toMatchObject(
      { status: 'paid', paidAt: NOW.toISOString() },
    );

    repo.rows = [];
    efi.charges.clear();
    await service.create(DOC, TENANT, 'test', {});
    const second = efi.createCharge.mock.calls[1][0].txid;
    await service.cancel(DOC, TENANT, 'test');
    expect(efi.cancelCharge).toHaveBeenCalledWith(second);
    expect(repo.rows[0].status).toBe('cancelled');
  });

  it('a refresh that fails at the provider keeps the charge open', async () => {
    const { service, efi } = await charged();
    efi.getCharge.mockRejectedValueOnce(new Error('not found'));
    await expect(service.get(DOC, TENANT, 'test', true)).resolves.toMatchObject(
      { status: 'open' },
    );
  });
});
