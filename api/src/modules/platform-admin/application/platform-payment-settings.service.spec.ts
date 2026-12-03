import { BadRequestException } from '@nestjs/common';
import type { PlatformAuditInput } from '../infra/platform-admin-audit.repository';
import { PlatformPaymentSettingsService } from './platform-payment-settings.service';

const actor = { authUserId: 'u-1', email: 'admin@example.com', ipHash: 'h' };

function build(opts: { invalidKey?: boolean } = {}) {
  const settings = {
    refresh: jest.fn(async () => undefined),
    view: jest.fn(() => ({ stripe: {}, woovi: {} })),
    save: jest.fn(async () => undefined),
  };
  const stripeSetup = {
    validateKey: jest.fn(async () => {
      if (opts.invalidKey)
        throw new BadRequestException({ code: 'STRIPE_KEY_INVALID' });
    }),
    webhookUrl: () => 'https://api.test/v1/webhooks/stripe',
    wooviWebhookUrl: () => 'https://api.test/v1/webhooks/woovi',
    provision: jest.fn(async () => ({
      account: { id: 'acct', name: null, live: false },
      plans: [{ slug: 'solo', ready: true }],
    })),
  };
  const wooviSetup = {
    validateAppId: jest.fn(async () => {
      if (opts.invalidKey)
        throw new BadRequestException({ code: 'WOOVI_APP_ID_INVALID' });
    }),
    check: jest.fn(),
    provision: jest.fn(async () => ({
      url: 'https://api.test/v1/webhooks/woovi',
      tokenSaved: true,
      ready: true,
      events: [
        { event: 'OPENPIX:CHARGE_COMPLETED', registered: true, active: true },
      ],
    })),
  };
  const audit = {
    insert: jest.fn(async (_row: PlatformAuditInput) => ({}) as never),
  };
  const service = new PlatformPaymentSettingsService(
    settings as never,
    stripeSetup as never,
    wooviSetup as never,
    audit as never,
  );
  return { service, settings, stripeSetup, wooviSetup, audit };
}

describe('PlatformPaymentSettingsService', () => {
  it('checks a new Stripe key with Stripe, saves it and audits only field names', async () => {
    const f = build();
    const result = await f.service.update(actor, {
      stripeSecretKey: 'sk_test_secret123',
      stripeEnabled: true,
    });
    expect(f.stripeSetup.validateKey).toHaveBeenCalledWith('sk_test_secret123');
    expect(f.settings.save).toHaveBeenCalledWith(
      { stripeSecretKey: 'sk_test_secret123', stripeEnabled: true },
      'admin@example.com',
    );
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment_settings_changed',
        success: true,
        payload: { fields: ['stripeEnabled', 'stripeSecretKey'] },
      }),
    );
    expect(JSON.stringify(f.audit.insert.mock.calls)).not.toContain(
      'sk_test_secret123',
    );
    expect(result.webhookUrls.stripe).toBe(
      'https://api.test/v1/webhooks/stripe',
    );
  });

  it('does not save a key Stripe rejects, and audits the failure', async () => {
    const f = build({ invalidKey: true });
    await expect(
      f.service.update(actor, { stripeSecretKey: 'sk_test_bad' }),
    ).rejects.toThrow(BadRequestException);
    expect(f.settings.save).not.toHaveBeenCalled();
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        payload: { fields: ['stripeSecretKey'], error: 'STRIPE_KEY_INVALID' },
      }),
    );
  });

  it('removing a key (empty value) does not call Stripe', async () => {
    const f = build();
    await f.service.update(actor, { stripeSecretKey: '' });
    expect(f.stripeSetup.validateKey).not.toHaveBeenCalled();
    expect(f.settings.save).toHaveBeenCalled();
  });

  it('audits the Stripe preparation', async () => {
    const f = build();
    await f.service.provision(actor);
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'card_billing_setup',
        success: true,
        payload: { live: false, plans: ['solo'] },
      }),
    );
  });

  it('checks a new Woovi App ID with Woovi before saving it', async () => {
    const f = build({ invalidKey: true });
    await expect(
      f.service.update(actor, { wooviAppId: 'app-id-value' }),
    ).rejects.toThrow();
    expect(f.wooviSetup.validateAppId).toHaveBeenCalledWith('app-id-value');
    expect(f.settings.save).not.toHaveBeenCalled();
  });

  it('registers the Woovi webhooks and audits only the event names', async () => {
    const f = build();
    await f.service.wooviProvision(actor);
    expect(f.wooviSetup.provision).toHaveBeenCalledWith('admin@example.com');
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'pix_billing_setup',
        success: true,
        payload: { events: ['OPENPIX:CHARGE_COMPLETED'] },
      }),
    );
  });
});
