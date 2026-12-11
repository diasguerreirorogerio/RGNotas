import * as sentry from '@/infra/observability/sentry-reporter';
import { runWithAuditActor } from '@/modules/account-audit/application/audit-actor.context';
import { FakeAccountAudit } from '@/modules/account-audit/testing/fake-account-audit';
import { failingAccountAudit } from '@/modules/account-audit/testing/failing-account-audit';
import type { AccountAuditRecorder } from '@/modules/account-audit/domain/account-audit';
import type { PaymentIntent } from '../domain/payment-intent';
import { PaymentFulfillmentService } from './payment-fulfillment.service';

const TENANT = '11111111-1111-4111-8111-111111111111';

function intent(over: Partial<PaymentIntent> = {}): PaymentIntent {
  return {
    id: 'pay-1',
    tenantId: TENANT,
    kind: 'avulso',
    planSlug: null,
    cycle: null,
    units: 10,
    amountCents: 990,
    provider: 'woovi',
    providerRef: 'ref-1',
    idempotencyKey: 'k',
    status: 'paid',
    expiresAt: null,
    paidAt: new Date(),
    checkout: null,
    createdAt: new Date(),
    ...over,
  };
}

function build(
  opts: {
    granted?: number;
    from?: string;
    audit?: AccountAuditRecorder;
    paidUntil?: Date | null;
    lockedMonthlyCents?: number | null;
  } = {},
) {
  const credits = {
    grantAvulso: jest
      .fn()
      .mockResolvedValue({ creditsGranted: opts.granted ?? 10 }),
  };
  const billing = {
    plan: jest.fn(async (slug: string) => ({ id: `id-${slug}`, slug })),
    current: jest.fn(async () => ({
      plan: { id: 'id-from', slug: opts.from ?? 'free' },
      billing: {
        paidUntil: opts.paidUntil ?? null,
        lockedMonthlyCents: opts.lockedMonthlyCents ?? null,
      },
    })),
    setPlan: jest.fn().mockResolvedValue(undefined),
    saveBilling: jest.fn().mockResolvedValue(undefined),
    locked: jest.fn(async (_t: string, work: () => Promise<unknown>) => work()),
  };
  const audit = opts.audit ?? new FakeAccountAudit();
  const events = { publishBestEffort: jest.fn() };
  const coupons = { redeem: jest.fn().mockResolvedValue(undefined) };
  const service = new PaymentFulfillmentService(
    credits as never,
    billing as never,
    events as never,
    audit,
    coupons as never,
  );
  return {
    service,
    coupons,
    credits,
    billing,
    events,
    audit: audit as FakeAccountAudit,
  };
}

describe('PaymentFulfillmentService audit', () => {
  afterEach(() => jest.restoreAllMocks());

  it('records a webhook payment confirmation as Sistema', async () => {
    const f = build();
    await f.service.apply(intent());
    expect(f.audit.events).toHaveLength(1);
    expect(f.audit.events[0]).toMatchObject({
      tenantId: TENANT,
      action: 'billing.payment_confirmed',
      actor: { type: 'system', id: null },
      target: { type: 'payment', id: 'pay-1' },
      metadata: {
        provider: 'woovi',
        method: 'pix',
        kind: 'avulso',
        units: 10,
        amount_cents: 990,
      },
    });
  });

  it('keeps the confirmation as Sistema even inside a member request scope', async () => {
    const f = build();
    await runWithAuditActor({ type: 'user', id: 'u1' }, () =>
      f.service.apply(intent()),
    );
    expect(f.audit.events[0].actor.type).toBe('system');
  });

  it('records nothing for a redelivered webhook that granted no credits', async () => {
    const f = build({ granted: 0 });
    await f.service.apply(intent());
    expect(f.audit.events).toHaveLength(0);
  });

  it('records the plan change and the confirmation for a plan payment', async () => {
    const f = build({ from: 'free' });
    await f.service.apply(
      intent({
        kind: 'plan',
        planSlug: 'solo',
        cycle: 'annual',
        units: null,
        amountCents: 50280,
      }),
    );
    expect(f.audit.events.map((e) => e.action)).toEqual([
      'billing.plan_changed',
      'billing.payment_confirmed',
    ]);
    expect(f.audit.events[0]).toMatchObject({
      tenantId: TENANT,
      target: { type: 'plan', id: 'solo', label: 'solo' },
      actor: { type: 'system', id: null },
      metadata: { from: 'free', to: 'solo' },
    });
  });

  it('does not record a plan change when the plan stays the same (a renewal)', async () => {
    const f = build({ from: 'solo' });
    await f.service.activatePlan(TENANT, 'solo', 'monthly');
    expect(f.audit.events).toHaveLength(0);
  });

  it('keeps the action when the recorder fails', async () => {
    jest.spyOn(sentry, 'captureRuntimeException').mockReturnValue(undefined);
    const f = build({ audit: failingAccountAudit() });
    await expect(f.service.apply(intent())).resolves.toBeUndefined();
    expect(f.credits.grantAvulso).toHaveBeenCalled();
    await expect(
      f.service.activatePlan(TENANT, 'solo', 'monthly'),
    ).resolves.toBeUndefined();
    expect(f.billing.setPlan).toHaveBeenCalled();
  });
});

describe('PaymentFulfillmentService price lock', () => {
  const saved = (f: ReturnType<typeof build>) =>
    (f.billing.saveBilling.mock.calls as unknown[][])[0][1] as Record<
      string,
      unknown
    >;

  it("a new plan locks today's catalog prices", async () => {
    const f = build({ from: 'free' });
    await f.service.activatePlan(TENANT, 'solo', 'monthly');
    expect(saved(f)).toMatchObject({
      lockedMonthlyCents: 5990,
      lockedAnnualMonthlyCents: 4190,
    });
  });

  it('a renewal of the same plan keeps the price it had', async () => {
    const f = build({ from: 'solo', lockedMonthlyCents: 4990 });
    await f.service.activatePlan(TENANT, 'solo', 'monthly');
    expect(saved(f)).not.toHaveProperty('lockedMonthlyCents');
  });
});

describe('PaymentFulfillmentService renewal', () => {
  const paidUntil = (f: ReturnType<typeof build>) =>
    (
      (f.billing.saveBilling.mock.calls as unknown[][])[0][1] as {
        paidUntil: Date;
      }
    ).paidUntil;
  const plan = (provider: 'pix_key' | 'woovi' | 'stripe' | 'efi') =>
    intent({
      kind: 'plan',
      planSlug: 'solo',
      cycle: 'monthly',
      units: null,
      provider,
    });

  it.each(['pix_key', 'woovi', 'stripe'] as const)(
    'paying the same plan early (%s) adds the month after the one still running',
    async (provider) => {
      const running = new Date(Date.now() + 6 * 86_400_000);
      const f = build({ from: 'solo', paidUntil: running });
      await f.service.apply(plan(provider));
      expect(paidUntil(f).getTime()).toBeGreaterThan(
        running.getTime() + 26.5 * 86_400_000,
      );
    },
  );

  it('a plan change, or a plan that already ended, counts from today', async () => {
    const running = new Date(Date.now() + 6 * 86_400_000);
    const change = build({ from: 'equipe', paidUntil: running });
    await change.service.apply(plan('pix_key'));
    expect(paidUntil(change).getTime()).toBeLessThan(
      running.getTime() + 26.5 * 86_400_000,
    );
    const ended = build({
      from: 'solo',
      paidUntil: new Date(Date.now() - 2 * 86_400_000),
    });
    await ended.service.apply(plan('pix_key'));
    expect(paidUntil(ended).getTime()).toBeGreaterThan(
      Date.now() + 27 * 86_400_000,
    );
  });

  it('asks for a receipt after a Pix plan payment, never after a card one', async () => {
    const pix = build({ from: 'solo' });
    await pix.service.apply(plan('woovi'));
    expect(pix.events.publishBestEffort).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'billing.plan-payment-confirmed',
        tenantId: TENANT,
      }),
    );
    const card = build({ from: 'solo' });
    await card.service.apply(plan('stripe'));
    expect(card.events.publishBestEffort).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: 'billing.plan-payment-confirmed' }),
    );
  });

  it('announces every sale to the admins: plans of any provider and extra invoices', async () => {
    for (const provider of ['efi', 'stripe'] as const) {
      const f = build({ from: 'solo' });
      await f.service.apply(plan(provider));
      expect(f.events.publishBestEffort).toHaveBeenCalledWith({
        name: 'billing.sale-confirmed',
        tenantId: TENANT,
        paymentId: 'pay-1',
      });
    }
    const avulso = build();
    await avulso.service.apply(intent());
    expect(avulso.events.publishBestEffort).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'billing.sale-confirmed' }),
    );
  });

  it('does not announce a redelivered extra-invoice payment that granted nothing', async () => {
    const f = build({ granted: 0 });
    await f.service.apply(intent());
    expect(f.events.publishBestEffort).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: 'billing.sale-confirmed' }),
    );
  });
});

describe('PaymentFulfillmentService coupons', () => {
  it('records the coupon as used when a plan payment with a coupon is delivered', async () => {
    const f = build();
    await f.service.apply(
      intent({
        kind: 'plan',
        planSlug: 'solo',
        cycle: 'annual',
        units: null,
        amountCents: 45252,
        couponId: 'c-1',
        discountCents: 5028,
      }),
    );
    expect(f.coupons.redeem).toHaveBeenCalledWith({
      couponId: 'c-1',
      tenantId: TENANT,
      paymentIntentId: 'pay-1',
      discountCents: 5028,
    });
  });

  it('records nothing for a payment without a coupon', async () => {
    const f = build();
    await f.service.apply(
      intent({ kind: 'plan', planSlug: 'solo', cycle: 'annual', units: null }),
    );
    expect(f.coupons.redeem).not.toHaveBeenCalled();
  });
});
