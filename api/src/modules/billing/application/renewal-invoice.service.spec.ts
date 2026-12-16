import { MemoryPaymentIntentStore } from './memory-payment-intent-store.testing';
import { RenewalInvoiceService } from './renewal-invoice.service';
import { PricingService } from '@/modules/plans/application/pricing.service';
import type { PaymentIntent } from '../domain/payment-intent';

const TENANT = '11111111-1111-4111-8111-111111111111';
// 2026-12-13 12:00 in São Paulo: 7 days before a plan due on 2026-12-20.
const NOW = new Date('2026-12-13T15:00:00Z');
const DUE = new Date('2026-12-20T15:00:00Z');

function setup(
  opts: {
    billing?: Record<string, unknown>;
    pixKeyReady?: boolean;
    enabled?: boolean;
    planSlug?: string;
    recipients?: string[];
  } = {},
) {
  const store = new MemoryPaymentIntentStore();
  const billingState = {
    stripeSubscriptionId: null,
    stripeStatus: 'active',
    paidUntil: DUE,
    complimentarySince: null,
    complimentaryUntil: null,
    billingEmail: null,
    ...opts.billing,
  };
  const billing = {
    current: jest.fn(async () => ({
      plan: { slug: opts.planSlug ?? 'solo', name: 'Solo' },
      billing: billingState,
    })),
    billing: jest.fn(async () => billingState),
    plan: jest.fn(async () => ({ slug: 'solo', name: 'Solo' })),
  };
  const pixKey = {
    enabled: () => opts.pixKeyReady ?? false,
    renewalAllowed: jest.fn(async () => true),
    start: jest.fn(async () => ({
      method: 'pix',
      brCode: '000201-static-qr',
      amountCents: 4_987,
    })),
  };
  const settings = {
    renewalNoticeConfig: () => ({
      enabled: opts.enabled ?? true,
      days: [7, 1],
      graceDays: 7,
    }),
    savedDisplayName: () => 'Contabilidade Exemplo',
  };
  const email = { enqueueNotice: jest.fn().mockResolvedValue(undefined) };
  const recipients = {
    emailsFor: jest.fn(async () => opts.recipients ?? ['dono@exemplo.com']),
    ownerUsersFor: jest.fn(async () => [{ name: 'Ana Souza' }]),
  };
  const claimed = new Set<string>();
  const ledger = {
    claim: jest.fn(async (_t: string, kind: string, period: string) => {
      const key = `${kind}:${period}`;
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    }),
    release: jest.fn(async (_t: string, kind: string, period: string) => {
      claimed.delete(`${kind}:${period}`);
    }),
  };
  const service = new RenewalInvoiceService(
    billing as never,
    store,
    pixKey as never,
    settings as never,
    new PricingService(),
    email as never,
    recipients as never,
    ledger as never,
    { get: () => 'https://painel.exemplo.com/app' } as never,
  );
  return { service, store, billing, pixKey, email, ledger, recipients };
}

const sentEmail = (email: { enqueueNotice: jest.Mock }, call = 0) =>
  (email.enqueueNotice.mock.calls as unknown[][])[call] as [
    string,
    {
      subject: string;
      text: string;
      attachments: Array<{
        filename: string;
        contentType: string;
        contentBase64: string;
      }>;
    },
  ];

describe('RenewalInvoiceService.sendNotice', () => {
  it('e-mails the invoice with the PDF attached, once per stage', async () => {
    const { service, email } = setup();
    expect(await service.sendNotice(TENANT, NOW)).toBe('sent');
    const [to, message] = sentEmail(email);
    expect(to).toBe('dono@exemplo.com');
    expect(message.subject).toBe('Sua fatura do plano Solo vence em 7 dias');
    expect(message.text).toContain('https://painel.exemplo.com/app/billing');
    expect(message.attachments[0]).toMatchObject({
      filename: expect.stringMatching(/^fatura-FAT-20261220-111111\.pdf$/),
      contentType: 'application/pdf',
    });
    expect(
      Buffer.from(message.attachments[0].contentBase64, 'base64')
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
    expect(await service.sendNotice(TENANT, NOW)).toBe('already-sent');
    expect(email.enqueueNotice).toHaveBeenCalledTimes(1);
  });

  it('puts the static Pix renewal charge in the invoice, kept until the grace ends', async () => {
    const { service, email, pixKey } = setup({ pixKeyReady: true });
    await service.sendNotice(TENANT, NOW);
    expect(pixKey.start).toHaveBeenCalledWith(
      TENANT,
      { kind: 'plan', planSlug: 'solo', cycle: 'monthly' },
      'renewal:2026-12-20',
      NOW,
      { expiresAt: new Date(DUE.getTime() + 7 * 86_400_000) },
    );
    const [, message] = sentEmail(email);
    expect(message.text).toContain('000201-static-qr');
    expect(message.text).toContain('R$');
  });

  it('a card subscription gets one notice that it will be charged, and nothing on the due date', async () => {
    const { service, email, pixKey } = setup({
      billing: { stripeSubscriptionId: 'sub_1' },
      pixKeyReady: true,
    });
    expect(await service.sendNotice(TENANT, NOW)).toBe('sent');
    expect(sentEmail(email)[1].subject).toBe(
      'Sua assinatura Solo renova em 7 dias',
    );
    expect(pixKey.start).not.toHaveBeenCalled();
    expect(await service.sendNotice(TENANT, DUE)).toBe('nothing-due');
  });

  it('uses the billing e-mail the workspace chose', async () => {
    const { service, email, recipients } = setup({
      billing: { billingEmail: 'Financeiro@Exemplo.com' },
    });
    await service.sendNotice(TENANT, NOW);
    expect(sentEmail(email)[0]).toBe('financeiro@exemplo.com');
    expect(recipients.emailsFor).not.toHaveBeenCalled();
  });

  it('sends nothing when switched off, for a complimentary or free plan, or far from the due date', async () => {
    expect(
      await setup({ enabled: false }).service.sendNotice(TENANT, NOW),
    ).toBe('off');
    expect(
      await setup({
        billing: { complimentarySince: new Date('2026-01-01') },
      }).service.sendNotice(TENANT, NOW),
    ).toBe('not-subscribed');
    expect(
      await setup({ planSlug: 'free' }).service.sendNotice(TENANT, NOW),
    ).toBe('not-subscribed');
    expect(
      await setup().service.sendNotice(
        TENANT,
        new Date('2026-12-01T15:00:00Z'),
      ),
    ).toBe('nothing-due');
    expect(
      await setup({ recipients: [] }).service.sendNotice(TENANT, NOW),
    ).toBe('no-recipient');
  });

  it('takes the claim back when the e-mail could not be queued', async () => {
    const { service, email, ledger } = setup();
    email.enqueueNotice.mockRejectedValueOnce(new Error('redis down'));
    await expect(service.sendNotice(TENANT, NOW)).rejects.toThrow('redis down');
    expect(ledger.release).toHaveBeenCalledWith(
      TENANT,
      'renewal-invoice',
      '2026-12-20:before-7',
    );
    expect(await service.sendNotice(TENANT, NOW)).toBe('sent');
  });
});

describe('RenewalInvoiceService receipts', () => {
  const paid = (provider: PaymentIntent['provider']): PaymentIntent => ({
    id: '22222222-2222-4222-8222-222222222222',
    tenantId: TENANT,
    kind: 'plan',
    planSlug: 'solo',
    cycle: 'monthly',
    units: null,
    amountCents: 4_987,
    provider,
    providerRef: `ref-${provider}`,
    idempotencyKey: null,
    status: 'paid',
    expiresAt: null,
    paidAt: NOW,
    checkout: null,
    createdAt: NOW,
  });

  it('sends a receipt with the PDF after a Pix payment, once', async () => {
    const { service, store, email } = setup();
    await store.insert(paid('pix_key'));
    expect(await service.sendReceipt(TENANT, paid('pix_key').id)).toBe('sent');
    const [, message] = sentEmail(email);
    expect(message.subject).toBe('Recebemos o pagamento do plano Solo');
    expect(message.attachments[0].filename).toMatch(/^recibo-REC-/);
    expect(await service.sendReceipt(TENANT, paid('pix_key').id)).toBe(
      'skipped',
    );
  });

  it('sends it again when the admin asks, and says why it cannot', async () => {
    const { service, store, email } = setup();
    await store.insert(paid('pix_key'));
    await service.sendReceipt(TENANT, paid('pix_key').id);
    expect(
      await service.receipt(TENANT, paid('pix_key').id, { force: true }),
    ).toEqual({ result: 'sent', to: ['dono@exemplo.com'] });
    expect(email.enqueueNotice).toHaveBeenCalledTimes(2);
    expect(await service.receipt(TENANT, 'missing', { force: true })).toEqual({
      result: 'skipped',
      reason: 'not-found',
    });
  });

  it('refuses a card payment even when forced', async () => {
    const { service, store } = setup();
    await store.insert(paid('stripe'));
    expect(
      await service.receipt(TENANT, paid('stripe').id, { force: true }),
    ).toEqual({ result: 'skipped', reason: 'card' });
  });

  it('says when nobody can receive it', async () => {
    const { service, store } = setup({ recipients: [] });
    await store.insert(paid('woovi'));
    expect(await service.receipt(TENANT, paid('woovi').id)).toMatchObject({
      result: 'skipped',
      reason: 'no-recipient',
    });
  });

  it('never after a card payment (the card processor sends its own)', async () => {
    const { service, store, email } = setup();
    await store.insert(paid('stripe'));
    expect(await service.sendReceipt(TENANT, paid('stripe').id)).toBe(
      'skipped',
    );
    expect(email.enqueueNotice).not.toHaveBeenCalled();
  });

  it('waits for a payment that is not paid yet', async () => {
    const { service, store } = setup();
    await store.insert({ ...paid('woovi'), status: 'pending' });
    expect(await service.sendReceipt(TENANT, paid('woovi').id)).toBe(
      'not-paid',
    );
  });
});

describe('RenewalInvoiceService for the billing page', () => {
  it('summarizes the next renewal and renders its PDF', async () => {
    const { service } = setup({ pixKeyReady: true });
    expect(await service.summary(TENANT, NOW)).toMatchObject({
      planSlug: 'solo',
      cycle: 'monthly',
      dueDate: DUE,
      method: 'pix_key',
      graceDays: 7,
      renewable: true,
    });
    expect(
      await setup({
        billing: { stripeSubscriptionId: 'sub_1' },
      }).service.summary(TENANT, NOW),
    ).toMatchObject({ method: 'card', renewable: false });
    const file = await service.currentPdf(TENANT, NOW);
    expect(file?.filename).toBe('FAT-20261220-111111.pdf');
    expect(file?.pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(
      await setup({ planSlug: 'free' }).service.summary(TENANT, NOW),
    ).toBeNull();
  });
});
