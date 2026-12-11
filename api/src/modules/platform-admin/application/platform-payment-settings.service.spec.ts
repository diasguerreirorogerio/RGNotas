import { BadRequestException } from '@nestjs/common';
import type { PlatformAuditInput } from '../infra/platform-admin-audit.repository';
import { PlatformPaymentSettingsService } from './platform-payment-settings.service';

const actor = { authUserId: 'u-1', email: 'admin@example.com', ipHash: 'h' };

function build(opts: { invalidKey?: boolean } = {}) {
  const mode: { stored: 'cloud' | 'self_hosted' | null } = { stored: null };
  const settings = {
    refresh: jest.fn(async () => undefined),
    view: jest.fn(() => ({ stripe: {}, woovi: {} })),
    save: jest.fn(async () => undefined),
    storedDeploymentMode: jest.fn(() => mode.stored),
    saveDeploymentMode: jest.fn(async (next: 'cloud' | 'self_hosted') => {
      mode.stored = next;
    }),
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
  const pixKey = {
    confirm: jest.fn(async (id: string) => ({
      id,
      tenantId: 't-1',
      kind: 'avulso',
      planSlug: null,
      units: 10,
      amountCents: 989,
    })),
    reject: jest.fn(async (id: string) => ({
      id,
      tenantId: 't-1',
      amountCents: 989,
    })),
    reviewStatement: jest.fn(async () => ({ credits: 0, matches: [] })),
  };
  const modeWatcher = { checkSoon: jest.fn() };
  const efiSetup = {
    validate: jest.fn(async () => undefined),
    check: jest.fn(),
    provision: jest.fn(async () => ({
      url: 'https://api/v1/webhooks/efi-pix',
      tokenSaved: true,
      registered: true,
      registeredElsewhere: false,
      ready: true,
    })),
  };
  const service = new PlatformPaymentSettingsService(
    settings as never,
    stripeSetup as never,
    wooviSetup as never,
    audit as never,
    pixKey as never,
    modeWatcher as never,
    efiSetup as never,
  );
  return {
    service,
    settings,
    stripeSetup,
    wooviSetup,
    audit,
    pixKey,
    modeWatcher,
    efiSetup,
  };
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

describe('PlatformPaymentSettingsService static Pix (pix_key)', () => {
  it('stores the key as the Pix directory does, and name and city as the QR carries them', async () => {
    const f = build();
    await f.service.update(actor, {
      pixKeyEnabled: true,
      pixKey: '12.345.678/0001-95',
      pixKeyName: 'Empresa Ação Ltda',
      pixKeyCity: 'Goiânia',
    });
    expect(f.settings.save).toHaveBeenCalledWith(
      {
        pixKeyEnabled: true,
        pixKey: '12345678000195',
        pixKeyName: 'Empresa Acao Ltda',
        pixKeyCity: 'Goiania',
      },
      'admin@example.com',
    );
  });

  it('refuses a key that is none of the five kinds, and audits the failure', async () => {
    const f = build();
    await expect(
      f.service.update(actor, { pixKey: 'not a key' }),
    ).rejects.toMatchObject({ response: { code: 'PIX_KEY_INVALID' } });
    expect(f.settings.save).not.toHaveBeenCalled();
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
    );
  });

  it('confirms and rejects with an audit naming the account', async () => {
    const f = build();
    await expect(
      f.service.confirmPixKey(actor, 'p-1', 'fit-1'),
    ).resolves.toEqual({ id: 'p-1', status: 'paid' });
    expect(f.pixKey.confirm).toHaveBeenCalledWith('p-1', 'fit-1');
    expect(f.audit.insert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'pix_key_payment_confirmed',
        targetTenantId: 't-1',
        success: true,
        payload: expect.objectContaining({
          payment_id: 'p-1',
          amount_cents: 989,
          by_statement: true,
        }),
      }),
    );
    await f.service.rejectPixKey(actor, 'p-2');
    expect(f.audit.insert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'pix_key_payment_rejected',
        targetTenantId: 't-1',
      }),
    );
  });

  it('audits a refused confirmation', async () => {
    const f = build();
    f.pixKey.confirm.mockRejectedValueOnce(
      new BadRequestException({ code: 'PAYMENT_NOT_PENDING' }),
    );
    await expect(f.service.confirmPixKey(actor, 'p-1', null)).rejects.toThrow();
    expect(f.audit.insert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        success: false,
        payload: { payment_id: 'p-1', error: 'PAYMENT_NOT_PENDING' },
      }),
    );
  });
});

describe('PlatformPaymentSettingsService deployment mode', () => {
  it('saves the mode, audits from and to, and restarts this process into it', async () => {
    const f = build();
    // Tests run in cloud (no DEPLOYMENT_MODE): switching to self_hosted needs a restart.
    const view = await f.service.setDeploymentMode(actor, 'self_hosted');
    expect(f.settings.saveDeploymentMode).toHaveBeenCalledWith(
      'self_hosted',
      actor.email,
    );
    expect(view).toMatchObject({
      deploymentMode: 'cloud',
      deploymentModeSaved: 'self_hosted',
      deploymentModeRestarting: true,
    });
    expect(f.modeWatcher.checkSoon).toHaveBeenCalled();
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'deployment_mode_changed',
        success: true,
        payload: { from: 'cloud', to: 'self_hosted' },
      }),
    );
  });

  it('saving the running mode restarts nothing', async () => {
    const f = build();
    const view = await f.service.setDeploymentMode(actor, 'cloud');
    expect(view.deploymentModeRestarting).toBe(false);
    expect(f.modeWatcher.checkSoon).not.toHaveBeenCalled();
  });

  it('shows a saved mode that startup refused, without claiming a restart', async () => {
    const f = build();
    await f.service.setDeploymentMode(actor, 'self_hosted');
    process.env.RGNOTAS_BLOCKED_DEPLOYMENT_MODE =
      'self_hosted:STORAGE_PROVIDER';
    try {
      const view = await f.service.get();
      expect(view).toMatchObject({
        deploymentModeSaved: 'self_hosted',
        deploymentModeRestarting: false,
        deploymentModeBlocked: {
          mode: 'self_hosted',
          missing: ['STORAGE_PROVIDER'],
        },
      });
    } finally {
      delete process.env.RGNOTAS_BLOCKED_DEPLOYMENT_MODE;
    }
  });

  it('refuses a mode the .env cannot start, saving and restarting nothing', async () => {
    const f = build();
    f.service.issuesForMode = jest.fn(() => [
      'STRIPE_SECRET_KEY',
      'STRIPE_PLATFORM_WEBHOOK_SECRET',
    ]);
    await expect(
      f.service.setDeploymentMode(actor, 'self_hosted'),
    ).rejects.toMatchObject({
      response: {
        code: 'DEPLOYMENT_MODE_CONFIG_INVALID',
        details: [
          expect.objectContaining({ field: 'STRIPE_SECRET_KEY' }),
          expect.objectContaining({ field: 'STRIPE_PLATFORM_WEBHOOK_SECRET' }),
        ],
      },
    });
    expect(f.service.issuesForMode).toHaveBeenCalledWith(
      process.env,
      'self_hosted',
    );
    expect(f.settings.saveDeploymentMode).not.toHaveBeenCalled();
    expect(f.modeWatcher.checkSoon).not.toHaveBeenCalled();
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'deployment_mode_changed',
        success: false,
        payload: {
          from: 'cloud',
          to: 'self_hosted',
          error: 'DEPLOYMENT_MODE_CONFIG_INVALID',
        },
      }),
    );
  });
});
