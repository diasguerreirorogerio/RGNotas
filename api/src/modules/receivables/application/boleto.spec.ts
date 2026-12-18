import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EmailService } from '@/modules/email/application/email.service';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import type { EfiBilletClient } from '@/infra/external/efi/efi-billet.client';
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

jest.mock('@/infra/external/efi/efi-pix.client', () => ({
  ...jest.requireActual<Record<string, unknown>>(
    '@/infra/external/efi/efi-pix.client',
  ),
  assertEfiCertificate: jest.fn(),
}));

const KEY = Buffer.alloc(32, 7).toString('base64');
const cipher = () =>
  new SecretsCipherService({
    getOrThrow: () => ({ secretsEncryptionKey: KEY }),
  } as unknown as ConstructorParameters<typeof SecretsCipherService>[0]);

const TENANT = '11111111-1111-4111-8111-111111111111';
const DOC = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-10T15:00:00Z');
const EFI_INPUT = {
  clientId: 'Client_Id_abc1234',
  clientSecret: 'Client_Secret_xyz9876',
  certificate: Buffer.from('fake-p12-bytes').toString('base64'),
  pixKey: '12.345.678/0001-95',
};

function fakeBillets() {
  const states = new Map<number, { status: string; paidAt: Date | null }>();
  let next = 900;
  return {
    states,
    createBillet: jest.fn((input: { amountCents: number }) => {
      const chargeId = ++next;
      states.set(chargeId, { status: 'waiting', paidAt: null });
      return Promise.resolve({
        chargeId,
        barcode: `23793.38128 60000.000003 ${chargeId} 1 ${input.amountCents}`,
        pixCode: `000201bolix${chargeId}`,
        pixQrCodeImage: 'data:image/svg+xml;base64,AAA',
        link: `https://boleto.example/${chargeId}`,
        pdfUrl: `https://boleto.example/${chargeId}.pdf`,
      });
    }),
    getBillet: jest.fn((chargeId: number) => {
      const state = states.get(chargeId) ?? { status: 'waiting', paidAt: null };
      return Promise.resolve({
        chargeId,
        status: state.status,
        totalCents: 15000,
        paid: state.status === 'paid' || state.status === 'settled',
        paidAt: state.paidAt,
      });
    }),
    cancelBillet: jest.fn().mockResolvedValue(undefined),
  };
}

function fakeEfiPix() {
  return {
    accessToken: jest.fn().mockResolvedValue('token'),
    setWebhook: jest.fn().mockResolvedValue(undefined),
    getWebhook: jest.fn().mockResolvedValue(null),
    deleteWebhook: jest.fn().mockResolvedValue(undefined),
    createCharge: jest.fn(),
    getCharge: jest.fn(),
    cancelCharge: jest.fn(),
  };
}

function setup(publicApiUrl = 'https://api.example.com') {
  const repo = new MemoryReceivablesRepository();
  const docs = new MemoryDocuments();
  const woovi = fakeWoovi();
  const efiPix = fakeEfiPix();
  const billets = fakeBillets();
  const billetFactory = jest.fn(
    (_credentials: EfiCredentials) => billets as unknown as EfiBilletClient,
  );
  const config = {
    get: () => ({ publicApiUrl, apiPrefix: 'v1' }),
  } as unknown as ConfigService;
  const accounts = new PixAccountService(
    repo,
    cipher(),
    config,
    () => woovi as unknown as WooviClient,
    () => efiPix as unknown as EfiPixClient,
    billetFactory,
  );
  const email = { enqueueNotice: jest.fn().mockResolvedValue(undefined) };
  const service = new PixChargeService(
    repo,
    docs,
    accounts,
    email as unknown as EmailService,
  );
  jest.spyOn(service, 'now').mockReturnValue(NOW);
  const doc: BillableDocument = {
    type: 'nfe',
    id: DOC,
    tenantId: TENANT,
    environment: 'test',
    companyId: '33333333-3333-4333-8333-333333333333',
    companyName: 'Padaria Boa',
    status: 'authorized',
    number: '77',
    totalCents: 15000,
    customer: {
      name: 'Maria Souza',
      taxId: '123.456.789-09',
      email: 'maria@example.com',
    },
  };
  docs.docs.push(doc);
  return { repo, doc, accounts, service, billets, billetFactory, email };
}

async function withEfi(publicApiUrl?: string) {
  const ctx = setup(publicApiUrl);
  await ctx.accounts.connectEfi(TENANT, 'test', EFI_INPUT);
  return ctx;
}

/** The uuid and token Efí would call back with, from the notification URL we gave it. */
function noticeOf(url: string) {
  const match = /\/webhooks\/efi-billet\/([0-9a-f-]{36})\/([^/]+)$/.exec(url);
  if (!match) throw new Error(`unexpected URL ${url}`);
  return { uuid: match[1], token: match[2] };
}

describe('Boleto com Pix (Efí)', () => {
  it('makes the boleto in the company Efí account, with the payer, due date and a notice URL', async () => {
    const { service, billets, billetFactory, repo } = await withEfi();
    const { charge, created } = await service.create(DOC, TENANT, 'test', {
      boleto: true,
      dueDays: 5,
    });
    expect(created).toBe(true);
    expect(billetFactory).toHaveBeenCalledWith(
      expect.objectContaining({ sandbox: true, clientId: 'Client_Id_abc1234' }),
    );
    const input = billets.createBillet.mock.calls[0][0] as unknown as {
      customId: string;
      notificationUrl: string;
    };
    expect(input).toMatchObject({
      amountCents: 15000,
      expireAt: '2026-12-15',
      description: 'NF-e 77 - Padaria Boa',
      payer: {
        name: 'Maria Souza',
        taxId: '12345678909',
        email: 'maria@example.com',
      },
    });
    expect(input.customId).toMatch(/^nfcob-[0-9a-f-]{36}$/);
    expect(input.notificationUrl).toMatch(
      /^https:\/\/api\.example\.com\/v1\/webhooks\/efi-billet\/[0-9a-f-]{36}\/[\w-]{32}$/,
    );
    expect(charge.billet).toEqual({
      barcode: expect.stringContaining('23793') as string,
      link: 'https://boleto.example/901',
      pdfUrl: 'https://boleto.example/901.pdf',
    });
    expect(charge.pix).toMatchObject({ brCode: '000201bolix901' });
    // Only the hash of the notice token is kept.
    const { token } = noticeOf(input.notificationUrl);
    expect(JSON.stringify(repo.rows[0])).not.toContain(token);
  });

  it('gives Efí no notice URL without a public https address', async () => {
    const { service, billets } = await withEfi('http://localhost:3000');
    await service.create(DOC, TENANT, 'test', { boleto: true });
    expect(
      (
        billets.createBillet.mock.calls[0][0] as unknown as {
          notificationUrl?: string;
        }
      ).notificationUrl,
    ).toBeUndefined();
  });

  it('needs an Efí account, R$ 5,00 or more and a customer with CPF or CNPJ', async () => {
    const none = setup();
    await expect(
      none.service.create(DOC, TENANT, 'test', { boleto: true }),
    ).rejects.toMatchObject({ response: { code: 'PIX_ACCOUNT_MISSING' } });

    const woovi = setup();
    await woovi.accounts.connect(
      TENANT,
      'test',
      'Q2xpZW50X0lkXzEyMzQ1Njc4OTA=',
    );
    await expect(
      woovi.service.create(DOC, TENANT, 'test', { boleto: true }),
    ).rejects.toMatchObject({ response: { code: 'BOLETO_NEEDS_EFI' } });

    const ctx = await withEfi();
    await expect(
      ctx.service.create(DOC, TENANT, 'test', {
        boleto: true,
        amountCents: 499,
      }),
    ).rejects.toMatchObject({ response: { code: 'BOLETO_AMOUNT_TOO_LOW' } });
    await expect(
      ctx.service.create(DOC, TENANT, 'test', { boleto: true, pix: false }),
    ).rejects.toMatchObject({ response: { code: 'BOLETO_NEEDS_CHARGE' } });
    ctx.doc.customer.taxId = null;
    await expect(
      ctx.service.create(DOC, TENANT, 'test', { boleto: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      ctx.service.create(DOC, TENANT, 'test', { boleto: true }),
    ).rejects.toMatchObject({ response: { code: 'BOLETO_CUSTOMER_INVALID' } });
    expect(ctx.billets.createBillet).not.toHaveBeenCalled();
    expect(ctx.repo.rows).toHaveLength(0);
  });

  it('marks it paid by boleto from the notice only after Efí says paid, once', async () => {
    const { service, billets, repo } = await withEfi();
    await service.create(DOC, TENANT, 'test', { boleto: true });
    const { uuid, token } = noticeOf(
      (
        billets.createBillet.mock.calls[0][0] as unknown as {
          notificationUrl: string;
        }
      ).notificationUrl,
    );
    await expect(service.handleEfiBilletWebhook(uuid, token)).resolves.toEqual({
      received: true,
      marked: false,
    });
    const paidAt = new Date('2026-12-11T13:00:00Z');
    billets.states.set(901, { status: 'paid', paidAt });
    await expect(service.handleEfiBilletWebhook(uuid, token)).resolves.toEqual({
      received: true,
      marked: true,
    });
    expect(repo.rows[0]).toMatchObject({
      status: 'paid',
      paidAt,
      paidVia: 'boleto',
    });
    await expect(service.handleEfiBilletWebhook(uuid, token)).resolves.toEqual({
      received: true,
      marked: false,
    });
  });

  it('refuses a notice with the wrong token or for an unknown boleto', async () => {
    const { service, billets } = await withEfi();
    await service.create(DOC, TENANT, 'test', { boleto: true });
    const { uuid } = noticeOf(
      (
        billets.createBillet.mock.calls[0][0] as unknown as {
          notificationUrl: string;
        }
      ).notificationUrl,
    );
    await expect(
      service.handleEfiBilletWebhook(uuid, 'wrong'),
    ).rejects.toMatchObject({ response: { code: 'PIX_WEBHOOK_INVALID' } });
    await expect(
      service.handleEfiBilletWebhook(
        '99999999-9999-4999-8999-999999999999',
        'x',
      ),
    ).rejects.toMatchObject({ response: { code: 'PIX_WEBHOOK_INVALID' } });
    expect(billets.getBillet).not.toHaveBeenCalled();
  });

  it('refreshes from Efí, and cancelling cancels the boleto there', async () => {
    const { service, billets, repo } = await withEfi();
    await service.create(DOC, TENANT, 'test', { boleto: true });
    billets.states.set(901, { status: 'settled', paidAt: null });
    await expect(service.get(DOC, TENANT, 'test', true)).resolves.toMatchObject(
      { status: 'paid', paidVia: 'boleto', paidAt: NOW.toISOString() },
    );

    repo.rows = [];
    await service.create(DOC, TENANT, 'test', { boleto: true });
    await service.cancel(DOC, TENANT, 'test');
    expect(billets.cancelBillet).toHaveBeenCalledWith(902);
    expect(repo.rows[0].status).toBe('cancelled');
  });

  it('cancelling a boleto the customer already paid marks it paid instead', async () => {
    const { service, billets, repo } = await withEfi();
    await service.create(DOC, TENANT, 'test', { boleto: true });
    billets.states.set(901, { status: 'paid', paidAt: null });
    await expect(service.cancel(DOC, TENANT, 'test')).rejects.toMatchObject({
      response: { code: 'PIX_CHARGE_ALREADY_PAID' },
    });
    expect(repo.rows[0]).toMatchObject({ status: 'paid', paidVia: 'boleto' });
    expect(billets.cancelBillet).not.toHaveBeenCalled();
  });

  it('e-mails the linha digitável and the boleto link', async () => {
    const { service, email } = await withEfi();
    const result = await service.create(DOC, TENANT, 'test', {
      boleto: true,
      sendEmail: true,
    });
    expect(result.emailQueued).toBe(true);
    const [to, message] = email.enqueueNotice.mock.calls[0] as [
      string,
      { subject: string; text: string },
    ];
    expect(to).toBe('maria@example.com');
    expect(message.subject).toContain('NF-e 77');
    expect(message.text).toContain('Linha digitável');
    expect(message.text).toContain('https://boleto.example/901');
    expect(message.text).toContain('000201bolix901');
  });

  it('the Pix notice route never marks a boleto paid', async () => {
    const { service, repo } = await withEfi();
    await service.create(DOC, TENANT, 'test', { boleto: true });
    const account = repo.accounts[0];
    const correlationId = repo.rows[0].pix!.correlationId;
    const txid = correlationId.slice('nfcob-'.length).replace(/-/g, '');
    account.webhookTokenHash = hashToken('t');
    await expect(
      service.handleEfiWebhook(account.id, 't', { pix: [{ txid }] }),
    ).resolves.toEqual({ received: true, marked: 0 });
    expect(repo.rows[0].status).toBe('open');
  });
});
