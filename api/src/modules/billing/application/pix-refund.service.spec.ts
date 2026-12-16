import { PixRefundService, refundIdOf } from './pix-refund.service';
import { MemoryPaymentIntentStore } from './memory-payment-intent-store.testing';
import { FakeAccountAudit } from '@/modules/account-audit/testing/fake-account-audit';
import type { PaymentIntent } from '../domain/payment-intent';
import { NotFoundException } from '@nestjs/common';

const tenant = '11111111-1111-4111-8111-111111111111';
const payId = '22222222-2222-4222-8222-222222222222';

function setup(efiStatus: 'processing' | 'done' | 'rejected' = 'processing') {
  const store = new MemoryPaymentIntentStore();
  const credits = {
    revokeAvulso: jest
      .fn()
      .mockResolvedValue({ granted: 10, revoked: 7, unrecovered: 3 }),
  };
  const efiClient = {
    refund: jest.fn().mockResolvedValue({ status: efiStatus, reference: 'D1' }),
  };
  const efi = { client: () => efiClient };
  const woovi = {
    refundCharge: jest.fn().mockResolvedValue({ status: 'done' }),
  };
  const wooviPayments = {
    cancelPixSubscription: jest.fn().mockResolvedValue(undefined),
  };
  const billingState = {
    plan: { slug: 'solo' },
    calls: [] as unknown[],
  };
  const billing = {
    locked: <T>(_t: string, work: () => Promise<T>) => work(),
    current: jest.fn(async () => ({ plan: billingState.plan })),
    plan: jest.fn(async (slug: string) => ({ id: `id-${slug}`, slug })),
    setPlan: jest.fn(async (_t: string, id: string) => {
      billingState.calls.push(['setPlan', id]);
    }),
    saveBilling: jest.fn(async (_t: string, patch: unknown) => {
      billingState.calls.push(['saveBilling', patch]);
    }),
  };
  const audit = new FakeAccountAudit();
  const service = new PixRefundService(
    store,
    billing as never,
    credits as never,
    efi as never,
    woovi as never,
    wooviPayments as never,
    audit,
  );
  const add = (patch: Partial<PaymentIntent> = {}) => {
    const row: PaymentIntent = {
      id: payId,
      tenantId: tenant,
      kind: 'avulso',
      planSlug: null,
      cycle: null,
      units: 10,
      amountCents: 990,
      provider: 'efi',
      providerRef: 'txid1',
      idempotencyKey: 'k',
      status: 'paid',
      expiresAt: null,
      paidAt: new Date(),
      checkout: null,
      createdAt: new Date(),
      ...patch,
    };
    store.rows.push(row);
    return row;
  };
  return {
    service,
    store,
    credits,
    efiClient,
    woovi,
    wooviPayments,
    billing,
    billingState,
    audit,
    add,
  };
}

describe('PixRefundService', () => {
  it('returns an Efí payment, takes back the unused notes and audits it', async () => {
    const f = setup();
    f.add();
    const result = await f.service.refund(tenant, payId, { endPlan: false });
    expect(f.efiClient.refund).toHaveBeenCalledWith(
      'txid1',
      refundIdOf({ id: payId }),
      990,
    );
    expect(refundIdOf({ id: payId })).toMatch(/^[a-f0-9]{32}$/);
    expect(f.credits.revokeAvulso).toHaveBeenCalledWith(tenant, 'efi:txid1', {
      reason: 'refund',
      refundedCents: 990,
      paidCents: 990,
    });
    expect(f.store.rows[0].status).toBe('refunded');
    expect(result).toMatchObject({
      refund: 'processing',
      unitsRevoked: 7,
      unitsUnrecovered: 3,
      planEnded: false,
      contractCancelled: null,
    });
    expect(f.audit.events[0]).toMatchObject({
      action: 'billing.payment_reversed',
      metadata: { provider: 'efi', reason: 'refund', units_revoked: 7 },
    });
  });

  it('returns a Woovi charge with a refund id of its own', async () => {
    const f = setup();
    f.add({ provider: 'woovi', providerRef: 'corr-1' });
    const result = await f.service.refund(tenant, payId, { endPlan: false });
    expect(f.woovi.refundCharge).toHaveBeenCalledWith(
      expect.objectContaining({
        chargeId: 'corr-1',
        correlationID: `refund-${payId}`,
        valueCents: 990,
      }),
    );
    expect(result.refund).toBe('done');
  });

  it('records a static Pix as returned by hand, without calling a provider', async () => {
    const f = setup();
    f.add({ provider: 'pix_key' });
    const result = await f.service.refund(tenant, payId, { endPlan: false });
    expect(result.refund).toBe('manual');
    expect(f.efiClient.refund).not.toHaveBeenCalled();
    expect(f.woovi.refundCharge).not.toHaveBeenCalled();
    expect(f.store.rows[0].status).toBe('refunded');
  });

  it('keeps the plan unless asked, and ends it on the free plan when asked', async () => {
    const keep = setup();
    keep.add({ kind: 'plan', planSlug: 'solo', cycle: 'annual', units: null });
    const kept = await keep.service.refund(tenant, payId, { endPlan: false });
    expect(kept.planEnded).toBe(false);
    expect(keep.billing.setPlan).not.toHaveBeenCalled();
    expect(keep.credits.revokeAvulso).not.toHaveBeenCalled();

    const end = setup();
    end.add({ kind: 'plan', planSlug: 'solo', cycle: 'annual', units: null });
    const ended = await end.service.refund(tenant, payId, { endPlan: true });
    expect(ended.planEnded).toBe(true);
    expect(end.billing.setPlan).toHaveBeenCalledWith(tenant, 'id-free');
    expect(end.billing.saveBilling).toHaveBeenCalledWith(
      tenant,
      expect.objectContaining({ paidUntil: null, stripeStatus: null }),
    );
    expect(end.audit.events.map((e) => e.action)).toEqual([
      'billing.payment_reversed',
      'billing.plan_changed',
    ]);
  });

  it('stops Pix Automático when a monthly Woovi plan is refunded and ended', async () => {
    const f = setup();
    f.add({
      kind: 'plan',
      planSlug: 'solo',
      cycle: 'monthly',
      units: null,
      provider: 'woovi',
    });
    f.wooviPayments.cancelPixSubscription.mockRejectedValueOnce(
      new Error('down'),
    );
    const result = await f.service.refund(tenant, payId, { endPlan: true });
    expect(f.wooviPayments.cancelPixSubscription).toHaveBeenCalledWith(tenant);
    expect(result.contractCancelled).toBe(false);

    const none = setup();
    none.add({
      kind: 'plan',
      planSlug: 'solo',
      cycle: 'monthly',
      units: null,
      provider: 'woovi',
    });
    none.wooviPayments.cancelPixSubscription.mockRejectedValueOnce(
      new NotFoundException(),
    );
    expect(
      (await none.service.refund(tenant, payId, { endPlan: true }))
        .contractCancelled,
    ).toBe(true);
  });

  it('changes nothing when the provider refuses the refund', async () => {
    const f = setup('rejected');
    f.add();
    await expect(
      f.service.refund(tenant, payId, { endPlan: false }),
    ).rejects.toMatchObject({ response: { code: 'PIX_REFUND_REJECTED' } });
    expect(f.store.rows[0].status).toBe('paid');
    expect(f.credits.revokeAvulso).not.toHaveBeenCalled();
    expect(f.audit.events).toHaveLength(0);
  });

  it('refuses card payments, unpaid ones, a second refund and unknown ids', async () => {
    const card = setup();
    card.add({ provider: 'stripe' });
    await expect(
      card.service.refund(tenant, payId, { endPlan: false }),
    ).rejects.toMatchObject({ response: { code: 'REFUND_IN_STRIPE' } });

    const pending = setup();
    pending.add({ status: 'pending' });
    await expect(
      pending.service.refund(tenant, payId, { endPlan: false }),
    ).rejects.toMatchObject({ response: { code: 'PAYMENT_NOT_REFUNDABLE' } });

    const twice = setup();
    twice.add();
    await twice.service.refund(tenant, payId, { endPlan: false });
    await expect(
      twice.service.refund(tenant, payId, { endPlan: false }),
    ).rejects.toMatchObject({ response: { code: 'PAYMENT_NOT_REFUNDABLE' } });
    expect(twice.efiClient.refund).toHaveBeenCalledTimes(1);

    const other = setup();
    other.add({ tenantId: '33333333-3333-4333-8333-333333333333' });
    await expect(
      other.service.refund(tenant, payId, { endPlan: false }),
    ).rejects.toMatchObject({ response: { code: 'RESOURCE_NOT_FOUND' } });
  });
});
