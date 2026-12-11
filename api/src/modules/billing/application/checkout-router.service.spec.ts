import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CheckoutRouterService } from './checkout-router.service';
import { FakeAccountAudit } from '@/modules/account-audit/testing/fake-account-audit';
import {
  DEFAULT_CATALOG,
  resetPlanCatalog,
  setPlanCatalog,
} from '@/modules/plans/domain/plan-catalog';

const tenant = '11111111-1111-4111-8111-111111111111';
const pixResult = { method: 'pix', brCode: 'BR', paymentLinkUrl: 'u' };

function setup(
  wooviEnabled = true,
  pixProvider: 'woovi' | 'efi' = 'woovi',
  efiReady = true,
) {
  const efi = {
    enabled: jest.fn().mockReturnValue(efiReady),
    startAvulso: jest.fn(),
    startPlan: jest.fn(),
  };
  const audit = new FakeAccountAudit();
  const pixKey = {
    enabled: jest.fn().mockReturnValue(true),
    start: jest.fn().mockResolvedValue({
      method: 'pix',
      brCode: 'STATIC',
      paymentLinkUrl: '',
      static: true,
      paymentId: 'pk-1',
    }),
    renewalAllowed: jest.fn().mockResolvedValue(false),
  };
  const woovi = {
    startAvulso: jest.fn().mockResolvedValue(pixResult),
    startPlan: jest.fn().mockResolvedValue(pixResult),
  };
  const stripe = {
    start: jest.fn().mockResolvedValue({ method: 'card', url: 'https://s/1' }),
  };
  const billing = {
    checkout: jest.fn().mockResolvedValue({ url: 'https://s/sub' }),
    hasLiveEntitlement: jest.fn().mockResolvedValue(false),
  };
  const coupons = {
    resolve: jest.fn().mockResolvedValue({
      id: 'c-1',
      code: 'BEMVINDO',
      description: null,
      percentOff: 10,
      amountOffCents: null,
      planSlugs: [],
      cycles: 'any',
      maxRedemptions: null,
      expiresAt: null,
      active: true,
      createdAt: new Date(),
    }),
  };
  const pricing = {
    calculateQuote: jest.fn().mockReturnValue({ chargeTotalCents: 120000 }),
  };
  const service = new CheckoutRouterService(
    woovi as never,
    stripe as never,
    billing as never,
    {
      enabled: wooviEnabled,
      appId: 'a',
      webhookToken: 't',
      apiUrl: 'x',
    },
    audit,
    pixKey as never,
    coupons as never,
    pricing as never,
    {
      current: jest
        .fn()
        .mockResolvedValue({ plan: { slug: 'free' }, billing: null }),
    } as never,
    efi as never,
    { pixProvider: () => pixProvider } as never,
    { enabled: true } as never,
  );
  return {
    service,
    woovi,
    stripe,
    billing,
    audit,
    pixKey,
    coupons,
    efi,
    pricing,
  };
}

describe('CheckoutRouterService audit', () => {
  it('records billing.charge_created with method, kind, units and amount, no secrets', async () => {
    const f = setup();
    f.woovi.startAvulso.mockResolvedValue({
      method: 'pix',
      brCode: 'SECRET-BR',
      paymentLinkUrl: 'https://pay/1',
      paymentId: 'pay-1',
    });
    await f.service.start(
      tenant,
      { kind: 'avulso', units: 50, method: 'pix' },
      'k',
    );
    expect(f.audit.events).toHaveLength(1);
    expect(f.audit.events[0]).toMatchObject({
      tenantId: tenant,
      environment: null,
      action: 'billing.charge_created',
      target: { type: 'payment', id: 'pay-1' },
      metadata: {
        method: 'pix',
        kind: 'avulso',
        units: 50,
        amount_cents: 4950,
      },
    });
    expect(JSON.stringify(f.audit.events)).not.toContain('SECRET-BR');
  });
  it('does not record when the provider fails', async () => {
    const f = setup();
    f.woovi.startAvulso.mockRejectedValue(new Error('boom'));
    await expect(
      f.service.start(tenant, { kind: 'avulso', units: 5, method: 'pix' }, 'k'),
    ).rejects.toThrow('boom');
    expect(f.audit.events).toHaveLength(0);
  });
});

describe('CheckoutRouterService', () => {
  it('pix + avulso -> Woovi charge', async () => {
    const f = setup();
    await expect(
      f.service.start(
        tenant,
        {
          kind: 'avulso',
          units: 10,
          method: 'pix',
          customer: { name: 'Ana', taxID: '52998224725' },
        },
        'k',
      ),
    ).resolves.toBe(pixResult);
    expect(f.woovi.startAvulso).toHaveBeenCalledWith(tenant, 10, 'k', {
      name: 'Ana',
      taxID: '52998224725',
    });
  });
  it('pix + plan -> Woovi plan flow with cycle and payer', async () => {
    const f = setup();
    const customer = { name: 'Ana', taxID: '12345678909' };
    await f.service.start(
      tenant,
      {
        kind: 'plan',
        planSlug: 'solo',
        cycle: 'monthly',
        method: 'pix',
        customer,
      },
      'k',
    );
    expect(f.woovi.startPlan).toHaveBeenCalledWith(
      tenant,
      'solo',
      'monthly',
      'k',
      customer,
      undefined,
    );
  });
  it('card + avulso and card + annual -> Stripe one-time payment', async () => {
    const f = setup();
    await f.service.start(
      tenant,
      { kind: 'avulso', units: 4, method: 'card' },
      'k',
    );
    expect(f.stripe.start).toHaveBeenCalledWith(
      tenant,
      { kind: 'avulso', units: 4 },
      'k',
    );
    await f.service.start(
      tenant,
      { kind: 'plan', planSlug: 'equipe', cycle: 'annual', method: 'card' },
      'k2',
    );
    expect(f.stripe.start).toHaveBeenLastCalledWith(
      tenant,
      { kind: 'plan', planSlug: 'equipe', cycle: 'annual' },
      'k2',
    );
  });
  it('card + monthly plan -> Stripe subscription checkout', async () => {
    const f = setup();
    await expect(
      f.service.start(
        tenant,
        { kind: 'plan', planSlug: 'solo', cycle: 'monthly', method: 'card' },
        'k',
      ),
    ).resolves.toEqual({ method: 'card', url: 'https://s/sub' });
    expect(f.billing.checkout).toHaveBeenCalledWith(tenant, 'solo', 'k');
  });
  it('sells a R$ 0,01 plan by Pix, but not by card (Stripe starts at R$ 0,50)', async () => {
    const f = setup();
    f.pricing.calculateQuote.mockReturnValue({ chargeTotalCents: 1 });
    await expect(
      f.service.start(
        tenant,
        { kind: 'plan', planSlug: 'solo', cycle: 'monthly', method: 'card' },
        'k',
      ),
    ).rejects.toMatchObject({ response: { code: 'CARD_AMOUNT_TOO_LOW' } });
    expect(f.billing.checkout).not.toHaveBeenCalled();
    await f.service.start(
      tenant,
      { kind: 'plan', planSlug: 'solo', cycle: 'annual', method: 'pix' },
      'k2',
    );
    expect(f.woovi.startPlan).toHaveBeenCalled();
  });

  it('refuses pix when Woovi is not enabled', async () => {
    const f = setup(false);
    await expect(
      f.service.start(tenant, { kind: 'avulso', units: 5, method: 'pix' }, 'k'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(f.woovi.startAvulso).not.toHaveBeenCalled();
  });
  it('refuses a new plan purchase while a paid plan is still active, but still sells avulso', async () => {
    const f = setup();
    f.billing.hasLiveEntitlement.mockResolvedValue(true);
    for (const method of ['pix', 'card'] as const)
      await expect(
        f.service.start(
          tenant,
          { kind: 'plan', planSlug: 'solo', cycle: 'annual', method },
          'k',
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    expect(f.woovi.startPlan).not.toHaveBeenCalled();
    expect(f.stripe.start).not.toHaveBeenCalled();
    expect(f.billing.checkout).not.toHaveBeenCalled();
    await f.service.start(
      tenant,
      { kind: 'avulso', units: 3, method: 'pix' },
      'k2',
    );
    expect(f.woovi.startAvulso).toHaveBeenCalled();
  });
  for (const [index, key] of [
    undefined,
    '',
    '   ',
    'k'.repeat(201),
  ].entries()) {
    it(`rejects the idempotency key #${index} with a 400 before anything else`, async () => {
      const f = setup();
      const attempt = f.service.start(
        tenant,
        { kind: 'avulso', units: 5, method: 'pix' },
        key as never,
      );
      await expect(attempt).rejects.toBeInstanceOf(BadRequestException);
      expect(f.woovi.startAvulso).not.toHaveBeenCalled();
    });
  }
});

describe('CheckoutRouterService static Pix (pix_key)', () => {
  it('routes pix_key to the static QR and audits the method', async () => {
    const f = setup(false);
    const result = await f.service.start(
      tenant,
      { kind: 'plan', planSlug: 'solo', cycle: 'monthly', method: 'pix_key' },
      'k',
    );
    expect(result).toMatchObject({ static: true, paymentId: 'pk-1' });
    expect(f.pixKey.start).toHaveBeenCalledWith(
      tenant,
      { kind: 'plan', planSlug: 'solo', cycle: 'monthly' },
      'k',
    );
    expect(f.woovi.startPlan).not.toHaveBeenCalled();
    expect(f.audit.events[0].metadata).toMatchObject({ method: 'pix_key' });
  });

  it('lets a static Pix plan be renewed in its last days, and nothing else', async () => {
    const f = setup();
    f.billing.hasLiveEntitlement.mockResolvedValue(true);
    const plan = {
      kind: 'plan' as const,
      planSlug: 'solo' as const,
      cycle: 'monthly' as const,
    };
    await expect(
      f.service.start(tenant, { ...plan, method: 'pix_key' }, 'k'),
    ).rejects.toBeInstanceOf(ConflictException);
    f.pixKey.renewalAllowed.mockResolvedValue(true);
    await expect(
      f.service.start(tenant, { ...plan, method: 'pix_key' }, 'k2'),
    ).resolves.toMatchObject({ static: true });
    await expect(
      f.service.start(tenant, { ...plan, method: 'pix' }, 'k3'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses a plan taken off sale, but lets its subscriber renew it', async () => {
    setPlanCatalog(
      DEFAULT_CATALOG.map((p) =>
        p.slug === 'solo' ? { ...p, sellable: false } : p,
      ),
    );
    try {
      const f = setup();
      const plan = {
        kind: 'plan' as const,
        planSlug: 'solo' as const,
        cycle: 'monthly' as const,
      };
      await expect(
        f.service.start(tenant, { ...plan, method: 'pix' }, 'k1'),
      ).rejects.toMatchObject({
        response: { code: 'PLAN_NOT_AVAILABLE' },
      });
      await expect(
        f.service.start(tenant, { ...plan, method: 'card' }, 'k2'),
      ).rejects.toBeInstanceOf(BadRequestException);
      f.billing.hasLiveEntitlement.mockResolvedValue(true);
      f.pixKey.renewalAllowed.mockResolvedValue(true);
      await expect(
        f.service.start(tenant, { ...plan, method: 'pix_key' }, 'k3'),
      ).resolves.toMatchObject({ static: true });
    } finally {
      resetPlanCatalog();
    }
  });

  it('lists the ways to pay', () => {
    expect(setup(false).service.methods()).toEqual({
      pix: false,
      pix_monthly: false,
      card: true,
      pix_key: true,
    });
  });
});

describe('CheckoutRouterService Pix by Efí', () => {
  it('offers Pix from Efí, without the monthly plan on Pix', () => {
    expect(setup(false, 'efi').service.methods()).toMatchObject({
      pix: true,
      pix_monthly: false,
    });
    expect(setup(true, 'efi', false).service.methods().pix).toBe(false);
    expect(setup(true, 'woovi').service.methods()).toMatchObject({
      pix: true,
      pix_monthly: true,
    });
  });

  it('sends Pix purchases to Efí when it is the chosen provider', async () => {
    const f = setup(true, 'efi');
    f.efi.startAvulso.mockResolvedValue({ method: 'pix', paymentId: 'p1' });
    await f.service.start(
      'tenant-1',
      { kind: 'avulso', units: 10, method: 'pix', customer: { name: 'Ana' } },
      'key-1',
    );
    expect(f.efi.startAvulso).toHaveBeenCalledWith('tenant-1', 10, 'key-1', {
      name: 'Ana',
    });
    expect(f.woovi.startAvulso).not.toHaveBeenCalled();
  });

  it('answers 503 when Efí is chosen but not ready', async () => {
    const f = setup(true, 'efi', false);
    await expect(
      f.service.start(
        'tenant-1',
        { kind: 'avulso', units: 10, method: 'pix' },
        'key-1',
      ),
    ).rejects.toMatchObject({ response: { code: 'PIX_UNAVAILABLE' } });
  });
});

describe('CheckoutRouterService coupons', () => {
  const plan = {
    kind: 'plan' as const,
    planSlug: 'solo' as const,
    couponCode: 'bemvindo',
  };

  it('passes the checked coupon to the annual Pix, the annual card and the static Pix', async () => {
    const f = setup();
    await f.service.start(
      tenant,
      { ...plan, cycle: 'annual', method: 'pix' },
      'k1',
    );
    expect(f.woovi.startPlan).toHaveBeenCalledWith(
      tenant,
      'solo',
      'annual',
      'k1',
      undefined,
      expect.objectContaining({ id: 'c-1' }),
    );
    await f.service.start(
      tenant,
      { ...plan, cycle: 'annual', method: 'card' },
      'k2',
    );
    expect(f.stripe.start).toHaveBeenCalledWith(
      tenant,
      expect.objectContaining({
        coupon: expect.objectContaining({ id: 'c-1' }),
      }),
      'k2',
    );
    await f.service.start(
      tenant,
      { ...plan, cycle: 'monthly', method: 'pix_key' },
      'k3',
    );
    expect(f.pixKey.start).toHaveBeenCalledWith(
      tenant,
      expect.objectContaining({
        coupon: expect.objectContaining({ id: 'c-1' }),
      }),
      'k3',
    );
    expect(f.coupons.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'bemvindo', tenantId: tenant }),
    );
  });

  it('refuses a coupon on an automatic monthly charge', async () => {
    const f = setup();
    for (const method of ['card', 'pix'] as const)
      await expect(
        f.service.start(tenant, { ...plan, cycle: 'monthly', method }, 'k'),
      ).rejects.toMatchObject({
        response: { code: 'COUPON_METHOD_UNSUPPORTED' },
      });
    expect(f.billing.checkout).not.toHaveBeenCalled();
    expect(f.woovi.startPlan).not.toHaveBeenCalled();
  });

  it('previews the discount on the current price', async () => {
    const f = setup();
    await expect(
      f.service.couponPreview(tenant, {
        code: 'bemvindo',
        planSlug: 'solo',
        cycle: 'annual',
        method: 'pix',
      }),
    ).resolves.toMatchObject({
      code: 'BEMVINDO',
      priceCents: 120000,
      discountCents: 12000,
      totalCents: 108000,
    });
  });
});
