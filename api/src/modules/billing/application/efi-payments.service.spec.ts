import { EfiPaymentsService } from './efi-payments.service';
import { MemoryPaymentIntentStore } from './memory-payment-intent-store.testing';
import { PaymentFulfillmentService } from './payment-fulfillment.service';
import { FakeAccountAudit } from '@/modules/account-audit/testing/fake-account-audit';
import { PricingService } from '@/modules/plans/application/pricing.service';
import type { EfiChargeState } from '@/infra/external/efi/efi-pix.client';

function setup(ready = true) {
  const store = new MemoryPaymentIntentStore();
  const states = new Map<string, Partial<EfiChargeState>>();
  const client = {
    createCharge: jest.fn(async (i: { txid: string }) => ({
      txid: i.txid,
      brCode: 'BR-EFI',
      qrCodeImage: 'data:image/png;base64,AA',
      paymentLinkUrl: 'https://pix.efi/v/1',
    })),
    // What Efí says about a charge; defaults to "paid in full".
    getCharge: jest.fn(async (txid: string): Promise<EfiChargeState> => {
      const row = store.rows.find((r) => r.providerRef === txid);
      return {
        txid,
        status: 'CONCLUIDA',
        amountCents: row?.amountCents ?? 0,
        paidCents: row?.amountCents ?? 0,
        paidAt: new Date('2026-12-10T12:00:00Z'),
        ...states.get(txid),
      };
    }),
  };
  const efi = {
    config: () => ({ ready, pixKey: 'chave@rg.com' }),
    client: () => client,
  };
  const credits = {
    grantAvulso: jest.fn().mockResolvedValue({ creditsGranted: 10 }),
  };
  const eventBus = { publishBestEffort: jest.fn() };
  const billing = {
    locked: jest.fn(async (_t: string, work: () => Promise<unknown>) =>
      store.transaction(work),
    ),
    plan: jest.fn(async (slug: string) => ({ id: `id-${slug}`, slug })),
    current: jest.fn(async () => ({ plan: { id: 'id-free', slug: 'free' } })),
    setPlan: jest.fn(async () => undefined),
    saveBilling: jest.fn(async () => undefined),
  };
  const service = new EfiPaymentsService(
    efi as never,
    store,
    new PaymentFulfillmentService(
      credits as never,
      billing as never,
      eventBus as never,
      new FakeAccountAudit(),
    ),
    new PricingService(),
    billing as never,
    eventBus as never,
  );
  return { service, store, client, credits, states, eventBus, billing };
}

const tenant = '11111111-1111-4111-8111-111111111111';

describe('EfiPaymentsService', () => {
  it('charges notes on the Efí key with the buyer and keeps the QR for the screen', async () => {
    const f = setup();
    const checkout = await f.service.startAvulso(tenant, 10, 'k1', {
      name: 'Ana',
      taxID: '123.456.789-09',
    });
    expect(f.client.createCharge).toHaveBeenCalledWith(
      expect.objectContaining({
        amountCents: f.store.rows[0].amountCents,
        pixKey: 'chave@rg.com',
        expiresInSeconds: 86400,
        payer: { name: 'Ana', taxId: '12345678909' },
      }),
    );
    expect(checkout).toMatchObject({
      method: 'pix',
      brCode: 'BR-EFI',
      qrCodeImage: 'data:image/png;base64,AA',
      paymentLinkUrl: 'https://pix.efi/v/1',
      paymentId: f.store.rows[0].id,
    });
    expect(f.store.rows[0]).toMatchObject({
      provider: 'efi',
      kind: 'avulso',
      units: 10,
      status: 'pending',
    });
    expect(f.store.rows[0].providerRef).toMatch(/^[a-f0-9]{32}$/);
  });

  it('replays the same purchase without a second charge', async () => {
    const f = setup();
    const first = await f.service.startAvulso(tenant, 10, 'same');
    const again = await f.service.startAvulso(tenant, 10, 'same');
    expect(again.paymentId).toBe(first.paymentId);
    expect(f.client.createCharge).toHaveBeenCalledTimes(1);
  });

  it('charges the annual plan once and refuses the monthly plan', async () => {
    const f = setup();
    await f.service.startPlan(tenant, 'solo', 'annual', 'k1');
    expect(f.store.rows[0]).toMatchObject({
      cycle: 'annual',
      amountCents: 50280,
    });
    await expect(
      f.service.startPlan(tenant, 'solo', 'monthly', 'k2'),
    ).rejects.toMatchObject({ response: { code: 'PIX_MONTHLY_UNAVAILABLE' } });
  });

  it('delivers the notes once when Efí confirms the payment, even if notified twice', async () => {
    const f = setup();
    await f.service.startAvulso(tenant, 10, 'k1');
    const txid = f.store.rows[0].providerRef;
    await f.service.handleNotification({ pix: [{ txid }, { txid }] });
    await f.service.handleNotification({ pix: [{ txid }] });
    expect(f.store.rows[0]).toMatchObject({ status: 'paid' });
    expect(f.store.rows[0].paidAt).toEqual(new Date('2026-12-10T12:00:00Z'));
    expect(f.credits.grantAvulso).toHaveBeenCalledTimes(1);
  });

  it('never trusts the notification alone: an unpaid charge stays pending', async () => {
    const f = setup();
    await f.service.startAvulso(tenant, 10, 'k1');
    const txid = f.store.rows[0].providerRef;
    f.states.set(txid, { status: 'ATIVA', paidCents: 0 });
    await f.service.handleNotification({ pix: [{ txid, valor: '999.00' }] });
    expect(f.store.rows[0].status).toBe('pending');
    expect(f.credits.grantAvulso).not.toHaveBeenCalled();
  });

  it('flags a different value instead of delivering', async () => {
    const f = setup();
    await f.service.startAvulso(tenant, 10, 'k1');
    const txid = f.store.rows[0].providerRef;
    f.states.set(txid, { paidCents: 1 });
    await f.service.handleNotification({ pix: [{ txid }] });
    expect(f.store.rows[0].status).toBe('mismatch');
    expect(f.credits.grantAvulso).not.toHaveBeenCalled();
    expect(f.eventBus.publishBestEffort).toHaveBeenCalledTimes(1);
  });

  it('ignores txids that are not ours', async () => {
    const f = setup();
    await f.service.handleNotification({ pix: [{ txid: 'other' }, {}] });
    expect(f.client.getCharge).not.toHaveBeenCalled();
  });

  it('the waiting screen confirms a paid charge without the webhook, and expires a removed one', async () => {
    const f = setup();
    await f.service.startAvulso(tenant, 10, 'k1');
    await f.service.startAvulso(tenant, 5, 'k2');
    const [paid, removed] = f.store.rows;
    f.states.set(removed.providerRef, {
      status: 'REMOVIDA_PELO_PSP',
      paidCents: 0,
    });
    await f.service.refreshPending(tenant, paid.id);
    await f.service.refreshPending(tenant, removed.id);
    await f.service.refreshPending(
      '22222222-2222-4222-8222-222222222222',
      paid.id,
    );
    expect(paid.status).toBe('paid');
    expect(removed.status).toBe('expired');
  });

  it('keeps the screen working when Efí is down', async () => {
    const f = setup();
    await f.service.startAvulso(tenant, 10, 'k1');
    f.client.getCharge.mockRejectedValueOnce(new Error('down'));
    await expect(
      f.service.refreshPending(tenant, f.store.rows[0].id),
    ).resolves.toBeUndefined();
    expect(f.store.rows[0].status).toBe('pending');
  });

  it('is offered only when Efí is ready', () => {
    expect(setup(true).service.enabled()).toBe(true);
    expect(setup(false).service.enabled()).toBe(false);
  });
});
