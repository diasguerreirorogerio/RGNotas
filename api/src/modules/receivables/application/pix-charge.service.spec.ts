import { ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EmailService } from '@/modules/email/application/email.service';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import type { WooviClient } from '@/infra/external/woovi/woovi.client';
import type { BillableDocument } from '../domain/receivable';
import {
  MemoryDocuments,
  MemoryReceivablesRepository,
  fakeWoovi,
} from '../testing/memory-receivables';
import { PixAccountService, hashToken } from './pix-account.service';
import {
  PixChargeService,
  dueDateFrom,
  secondsUntilEndOf,
} from './pix-charge.service';

const KEY = Buffer.alloc(32, 7).toString('base64');
const cipher = () =>
  new SecretsCipherService({
    getOrThrow: () => ({ secretsEncryptionKey: KEY }),
  } as unknown as ConstructorParameters<typeof SecretsCipherService>[0]);

const TENANT = '11111111-1111-4111-8111-111111111111';
const DOC = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-10T15:00:00Z');

function setup() {
  const repo = new MemoryReceivablesRepository();
  const docs = new MemoryDocuments();
  const woovi = fakeWoovi();
  const config = {
    get: () => ({ publicApiUrl: 'https://api.example.com/', apiPrefix: 'v1' }),
  } as unknown as ConfigService;
  const accounts = new PixAccountService(
    repo,
    cipher(),
    config,
    () => woovi as unknown as WooviClient,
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
  return { repo, docs, woovi, accounts, email, service, doc };
}

async function connected() {
  const ctx = setup();
  await ctx.accounts.connect(TENANT, 'test', 'Q2xpZW50X0lkXzEyMzQ1Njc4OTA=');
  return ctx;
}

describe('due dates', () => {
  it('counts days from today in São Paulo and expires at the end of the due day', () => {
    // 01:00 UTC on the 11th is still the 10th in São Paulo.
    expect(dueDateFrom(new Date('2026-12-11T01:00:00Z'), 3)).toBe('2026-12-13');
    expect(dueDateFrom(new Date('2026-12-31T15:00:00Z'), 1)).toBe('2027-01-01');
    expect(secondsUntilEndOf('2026-12-10', NOW)).toBe(
      (Date.parse('2026-12-11T02:59:59Z') - NOW.getTime()) / 1000,
    );
  });
});

describe('PixChargeService', () => {
  it('asks to connect a Woovi account first', async () => {
    const { service } = setup();
    await expect(service.create(DOC, TENANT, 'test', {})).rejects.toMatchObject(
      {
        response: { code: 'PIX_ACCOUNT_MISSING' },
      },
    );
  });

  it('charges the note total in the company account, with the customer, and reuses the open charge', async () => {
    const { service, woovi } = await connected();
    const first = await service.create(DOC, TENANT, 'test', {});
    expect(first).toMatchObject({
      created: true,
      emailQueued: false,
      charge: {
        status: 'open',
        amountCents: 15000,
        dueDate: '2026-12-13',
        documentNumber: '77',
        pix: { paymentLink: 'https://pay.example/c' },
      },
    });
    const call = woovi.createCharge.mock.calls[0][0] as Record<string, unknown>;
    expect(call).toMatchObject({
      valueCents: 15000,
      comment: 'NF-e 77 - Padaria Boa',
      customer: {
        name: 'Maria Souza',
        taxID: '12345678909',
        email: 'maria@example.com',
      },
    });
    expect(String(call.correlationID)).toMatch(/^nfcob-/);
    const again = await service.create(DOC, TENANT, 'test', {
      amountCents: 100,
    });
    expect(again).toMatchObject({
      created: false,
      charge: { id: first.charge.id },
    });
    expect(woovi.createCharge).toHaveBeenCalledTimes(1);
  });

  it('refuses a note that is not authorized and amounts above the total', async () => {
    const { service, doc } = await connected();
    await expect(
      service.create(DOC, TENANT, 'test', { amountCents: 15001 }),
    ).rejects.toMatchObject({
      response: { code: 'PIX_CHARGE_AMOUNT_INVALID' },
    });
    await expect(
      service.create(DOC, TENANT, 'test', { dueDays: 31 }),
    ).rejects.toMatchObject({ response: { code: 'PIX_CHARGE_DUE_INVALID' } });
    doc.status = 'cancelled';
    await expect(service.create(DOC, TENANT, 'test', {})).rejects.toMatchObject(
      {
        response: { code: 'INVOICE_NOT_CHARGEABLE' },
      },
    );
  });

  it('checks the permission of the kind of note', async () => {
    const { service } = await connected();
    const guard = jest.fn((type: string) => {
      if (type === 'nfe') throw new ForbiddenException();
    });
    await expect(
      service.create(DOC, TENANT, 'test', {}, guard),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(guard).toHaveBeenCalledWith('nfe');
  });

  it('e-mails the charge in the company name, without product branding', async () => {
    const { service, email, doc } = await connected();
    await expect(
      service.create(DOC, TENANT, 'test', { sendEmail: true }),
    ).resolves.toMatchObject({ emailQueued: true });
    const [to, message] = email.enqueueNotice.mock.calls[0] as [
      string,
      { subject: string; fromName: string; text: string; html: string },
    ];
    expect(to).toBe('maria@example.com');
    expect(message.fromName).toBe('Padaria Boa');
    expect(message.subject).toBe('[TESTE] Cobrança da NF-e 77 - Padaria Boa');
    expect(message.text).toContain('R$ 150,00');
    expect(message.text).toContain('13/12/2026');
    expect(message.html + message.text).not.toMatch(/RG ?Notas/i);
    doc.customer.email = null;
    await expect(
      service.create(DOC, TENANT, 'test', { sendEmail: true }),
    ).rejects.toMatchObject({ response: { code: 'CUSTOMER_EMAIL_MISSING' } });
  });

  it('marks it paid on refresh when Woovi says so (a missed webhook)', async () => {
    const { service, woovi } = await connected();
    const { charge } = await service.create(DOC, TENANT, 'test', {});
    await expect(service.get(DOC, TENANT, 'test', true)).resolves.toMatchObject(
      {
        status: 'open',
      },
    );
    const id = (
      woovi.createCharge.mock.calls[0][0] as { correlationID: string }
    ).correlationID;
    woovi.charges.set(id, { status: 'COMPLETED', value: 15000 });
    await expect(service.get(DOC, TENANT, 'test')).resolves.toMatchObject({
      status: 'open',
    });
    await expect(service.get(DOC, TENANT, 'test', true)).resolves.toMatchObject(
      {
        id: charge.id,
        status: 'paid',
        paidVia: 'pix',
      },
    );
  });

  it('cancels an open charge at Woovi, but not one already paid', async () => {
    const { service, woovi, repo } = await connected();
    await service.create(DOC, TENANT, 'test', {});
    await service.cancel(DOC, TENANT, 'test');
    expect(woovi.deleteCharge).toHaveBeenCalledTimes(1);
    expect(repo.rows[0].status).toBe('cancelled');
    await expect(service.cancel(DOC, TENANT, 'test')).rejects.toMatchObject({
      response: { code: 'PIX_CHARGE_NOT_FOUND' },
    });
    await service.create(DOC, TENANT, 'test', {});
    const id = (
      woovi.createCharge.mock.calls[1][0] as { correlationID: string }
    ).correlationID;
    woovi.charges.set(id, { status: 'COMPLETED', value: 15000 });
    await expect(service.cancel(DOC, TENANT, 'test')).rejects.toMatchObject({
      response: { code: 'PIX_CHARGE_ALREADY_PAID' },
    });
    expect(repo.rows[1].status).toBe('paid');
  });

  describe('webhook', () => {
    async function withCharge() {
      const ctx = await connected();
      const token = 'webhook-token';
      ctx.repo.accounts[0].webhookTokenHash = hashToken(token);
      await ctx.service.create(DOC, TENANT, 'test', {});
      const correlationID = (
        ctx.woovi.createCharge.mock.calls[0][0] as { correlationID: string }
      ).correlationID;
      return {
        ...ctx,
        token,
        correlationID,
        accountId: ctx.repo.accounts[0].id,
      };
    }

    it('refuses a wrong token or an unknown account', async () => {
      const { service, accountId } = await withCharge();
      await expect(
        service.handleWebhook(accountId, 'nope', {}),
      ).rejects.toMatchObject({ response: { code: 'PIX_WEBHOOK_INVALID' } });
      await expect(
        service.handleWebhook(
          '44444444-4444-4444-8444-444444444444',
          'webhook-token',
          {},
        ),
      ).rejects.toMatchObject({ response: { code: 'PIX_WEBHOOK_INVALID' } });
    });

    it('marks the charge paid only after Woovi confirms it, once', async () => {
      const { service, accountId, token, correlationID, woovi, repo } =
        await withCharge();
      const event = {
        event: 'OPENPIX:CHARGE_COMPLETED',
        charge: { correlationID, paidAt: '2026-12-11T13:00:00Z' },
      };
      await expect(
        service.handleWebhook(accountId, token, event),
      ).resolves.toEqual({
        received: true,
        marked: false,
      });
      woovi.charges.set(correlationID, { status: 'COMPLETED', value: 15000 });
      await expect(
        service.handleWebhook(accountId, `Bearer ${token}`, event),
      ).resolves.toEqual({ received: true, marked: true });
      expect(repo.rows[0]).toMatchObject({
        status: 'paid',
        paidAt: new Date('2026-12-11T13:00:00Z'),
      });
      await expect(
        service.handleWebhook(accountId, token, event),
      ).resolves.toEqual({
        received: true,
        marked: false,
      });
    });

    it('ignores the test delivery and charges that are not for a note', async () => {
      const { service, accountId, token } = await withCharge();
      await expect(
        service.handleWebhook(accountId, token, { evento: 'teste_webhook' }),
      ).resolves.toEqual({ received: true, marked: false });
      await expect(
        service.handleWebhook(accountId, token, {
          event: 'OPENPIX:CHARGE_COMPLETED',
          charge: { correlationID: 'plan-123' },
        }),
      ).resolves.toEqual({ received: true, marked: false });
    });
  });
});
