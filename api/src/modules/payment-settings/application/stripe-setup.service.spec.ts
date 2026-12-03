import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { StripeSetupService } from './stripe-setup.service';
import type { PaymentSettingsService } from './payment-settings.service';

type Price = {
  id: string;
  active: boolean;
  currency: string;
  unit_amount: number;
  lookup_key: string;
  recurring: { interval: string; usage_type: string };
  metadata: Record<string, string>;
};

/** A tiny in-memory Stripe account. */
function fakeStripe(opts: { badKey?: boolean } = {}) {
  const state = {
    products: [] as {
      id: string;
      name: string;
      active: boolean;
      metadata: Record<string, string>;
    }[],
    prices: [] as Price[],
    portals: [] as { id: string; metadata: Record<string, string> }[],
    endpoints: [] as {
      id: string;
      url: string;
      status: string;
      secret?: string;
    }[],
    deleted: [] as string[],
  };
  let n = 0;
  const id = (p: string) => `${p}_${++n}`;
  async function* iterate<T>(list: T[]) {
    for (const item of list) yield item;
  }
  const stripe = {
    accounts: {
      retrieveCurrent: jest.fn(async () => {
        if (opts.badKey)
          throw Object.assign(new Error('bad'), {
            type: 'StripeAuthenticationError',
          });
        return {
          id: 'acct_1',
          settings: { dashboard: { display_name: 'Loja' } },
        };
      }),
    },
    products: {
      list: () => iterate(state.products),
      create: jest.fn(
        async (p: { name: string; metadata: Record<string, string> }) => {
          const product = { id: id('prod'), active: true, ...p };
          state.products.push(product);
          return product;
        },
      ),
      update: jest.fn(async (pid: string, p: object) =>
        Object.assign(
          state.products.find((x) => x.id === pid)!,
          p,
        ),
      ),
    },
    prices: {
      list: async (q: { lookup_keys: string[]; active?: boolean }) => ({
        data: state.prices.filter(
          (p) =>
            q.lookup_keys.includes(p.lookup_key) &&
            (q.active === undefined || p.active === q.active),
        ),
      }),
      create: jest.fn(
        async (p: {
          unit_amount: number;
          lookup_key: string;
          currency: string;
          metadata: Record<string, string>;
        }) => {
          for (const old of state.prices)
            if (old.lookup_key === p.lookup_key)
              old.lookup_key = `${old.lookup_key}-moved`;
          const price = {
            id: id('price'),
            active: true,
            ...p,
            recurring: { interval: 'month', usage_type: 'licensed' },
          };
          state.prices.push(price);
          return price;
        },
      ),
      update: jest.fn(async (pid: string, p: object) =>
        Object.assign(
          state.prices.find((x) => x.id === pid)!,
          p,
        ),
      ),
    },
    billingPortal: {
      configurations: {
        list: () => iterate(state.portals),
        create: jest.fn(async (p: { metadata: Record<string, string> }) => {
          const portal = { id: id('bpc'), ...p };
          state.portals.push(portal);
          return portal;
        }),
        update: jest.fn(async (pid: string) =>
          state.portals.find((x) => x.id === pid)!,
        ),
      },
    },
    webhookEndpoints: {
      list: async () => ({ data: state.endpoints }),
      retrieve: async (eid: string) =>
        state.endpoints.find((e) => e.id === eid)!,
      create: jest.fn(async (p: { url: string }) => {
        const endpoint = {
          id: id('we'),
          url: p.url,
          status: 'enabled',
          secret: `whsec_${n}`,
        };
        state.endpoints.push(endpoint);
        return endpoint;
      }),
      update: jest.fn(async (eid: string) =>
        state.endpoints.find((e) => e.id === eid)!,
      ),
      del: jest.fn(async (eid: string) => {
        state.deleted.push(eid);
        state.endpoints = state.endpoints.filter((e) => e.id !== eid);
      }),
    },
  };
  return { stripe, state };
}

const fake = { current: fakeStripe() };
jest.mock('@/infra/external/stripe/stripe.gateway', () => ({
  BILLING_API_VERSION: 'test',
  createStripeClient: () => fake.current.stripe,
}));

function settingsDouble() {
  const saved: Record<string, unknown> = {};
  let webhookSource: 'panel' | 'env' | 'none' = 'none';
  const settings = {
    stripeConfig: () => ({
      secretKey: 'sk_test_abc',
      portalConfigurationId:
        (saved.stripePortalConfigurationId as string) ?? '',
      checkoutCancelUrl: 'https://app.test/app/billing/cancel',
    }),
    checkoutDisplayName: () => 'Minha Marca',
    view: () => ({
      stripe: {
        webhookEndpointId: (saved.stripeWebhookEndpointId as string) ?? null,
        webhookSecret: { source: webhookSource },
      },
    }),
    save: jest.fn(async (patch: Record<string, unknown>) => {
      Object.assign(saved, patch);
      if (patch.stripeWebhookSecret) webhookSource = 'panel';
    }),
  };
  return { settings, saved };
}

function build(publicApiUrl: string | null = 'https://api.example.com/') {
  const { settings, saved } = settingsDouble();
  const config = new ConfigService({
    app: { publicApiUrl: publicApiUrl ?? undefined, apiPrefix: 'v1' },
  });
  const service = new StripeSetupService(
    settings as unknown as PaymentSettingsService,
    new PricingService(),
    config,
  );
  return { service, saved, settings };
}

const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code: string }).code;

beforeEach(() => {
  fake.current = fakeStripe();
});

describe('StripeSetupService', () => {
  it('builds the webhook URLs from PUBLIC_API_URL', () => {
    const { service } = build();
    expect(service.webhookUrl()).toBe(
      'https://api.example.com/v1/webhooks/stripe',
    );
    expect(service.wooviWebhookUrl()).toBe(
      'https://api.example.com/v1/webhooks/woovi',
    );
    expect(build(null).service.webhookUrl()).toBeNull();
  });

  it('refuses a key that does not look like a Stripe secret key, or that Stripe rejects', async () => {
    const { service } = build();
    expect(
      codeOf(await service.validateKey('pk_test_x').catch((e: unknown) => e)),
    ).toBe('STRIPE_KEY_INVALID');
    fake.current = fakeStripe({ badKey: true });
    expect(
      codeOf(await service.validateKey('sk_test_abc').catch((e: unknown) => e)),
    ).toBe('STRIPE_KEY_INVALID');
  });

  it('creates prices, portal and webhook, and saves the portal id and webhook secret', async () => {
    const { service, saved } = build();
    const result = await service.provision('admin@example.com');
    const { state } = fake.current;
    expect(state.prices.map((p) => p.lookup_key).sort()).toEqual([
      'rgnotas_empresa_monthly',
      'rgnotas_equipe_monthly',
      'rgnotas_escala_monthly',
      'rgnotas_solo_monthly',
    ]);
    expect(state.products.map((p) => p.name)).toContain('Minha Marca Solo');
    expect(saved.stripePortalConfigurationId).toBe(state.portals[0].id);
    expect(saved.stripeWebhookEndpointId).toBe(state.endpoints[0].id);
    expect(saved.stripeWebhookSecret).toMatch(/^whsec_/);
    expect(state.endpoints[0].url).toBe(
      'https://api.example.com/v1/webhooks/stripe',
    );
    expect(result.plans.every((p) => p.ready)).toBe(true);
    expect(result.portalReady).toBe(true);
    expect(result.webhook.ready).toBe(true);
    expect(result.account).toEqual({ id: 'acct_1', name: 'Loja', live: false });
  });

  it('running it again changes nothing that is already right', async () => {
    const { service } = build();
    await service.provision(null);
    const { stripe, state } = fake.current;
    stripe.prices.create.mockClear();
    stripe.webhookEndpoints.create.mockClear();
    await service.provision(null);
    expect(stripe.prices.create).not.toHaveBeenCalled();
    expect(stripe.webhookEndpoints.create).not.toHaveBeenCalled();
    expect(stripe.webhookEndpoints.update).toHaveBeenCalled();
    expect(state.deleted).toEqual([]);
  });

  it('replaces an endpoint at our URL whose secret is unknown', async () => {
    const { service, saved } = build();
    fake.current.state.endpoints.push({
      id: 'we_manual',
      url: 'https://api.example.com/v1/webhooks/stripe',
      status: 'enabled',
    });
    await service.provision(null);
    expect(fake.current.state.deleted).toEqual(['we_manual']);
    expect(saved.stripeWebhookEndpointId).not.toBe('we_manual');
  });

  it('a price with an old amount is replaced and the old one deactivated', async () => {
    const { service } = build();
    fake.current.state.prices.push({
      id: 'price_old',
      active: true,
      currency: 'brl',
      unit_amount: 100,
      lookup_key: 'rgnotas_solo_monthly',
      recurring: { interval: 'month', usage_type: 'licensed' },
      metadata: {},
    });
    await service.provision(null);
    expect(
      fake.current.state.prices.find((p) => p.id === 'price_old')?.active,
    ).toBe(false);
  });

  it('asks for PUBLIC_API_URL before registering the webhook', async () => {
    const { service } = build(null);
    expect(codeOf(await service.provision(null).catch((e: unknown) => e))).toBe(
      'PUBLIC_API_URL_MISSING',
    );
  });

  it('check lists the plans still missing in Stripe', async () => {
    const { service } = build();
    const result = await service.check();
    expect(result.plans.map((p) => p.ready)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(result.portalReady).toBe(false);
  });
});
