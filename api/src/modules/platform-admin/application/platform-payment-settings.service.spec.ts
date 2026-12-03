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
  const audit = {
    insert: jest.fn(async (_row: PlatformAuditInput) => ({}) as never),
  };
  const service = new PlatformPaymentSettingsService(
    settings as never,
    stripeSetup as never,
    audit as never,
  );
  return { service, settings, stripeSetup, audit };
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
});
