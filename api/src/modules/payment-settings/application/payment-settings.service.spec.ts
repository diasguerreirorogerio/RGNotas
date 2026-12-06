import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import {
  EMPTY_PAYMENT_SETTINGS,
  PaymentSettingsRepository,
  type StoredPaymentSettings,
} from '../domain/payment-settings';
import {
  parseNoticeDays,
  PaymentSettingsService,
} from './payment-settings.service';
import {
  paymentGraceDays,
  setPaymentGraceDays,
} from '@/modules/billing/domain/billing-policy';

const env = {
  stripe: {
    enabled: false,
    secretKey: 'sk_test_env1234',
    platformWebhookSecret: '',
    portalConfigurationId: '',
    checkoutCancelUrl: 'https://app.test/app/billing/cancel',
  },
  woovi: {
    enabled: false,
    appId: '',
    webhookToken: '',
    apiUrl: 'https://api.woovi.test',
  },
  meta: { secretsEncryptionKey: randomBytes(32).toString('base64') },
};

class MemoryRepository extends PaymentSettingsRepository {
  row: StoredPaymentSettings = { ...EMPTY_PAYMENT_SETTINGS };
  failLoad = false;
  load() {
    if (this.failLoad) return Promise.reject(new Error('db down'));
    return Promise.resolve({ ...this.row });
  }
  save(patch: Partial<StoredPaymentSettings>, by: string | null) {
    const values = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== undefined),
    );
    this.row = {
      ...this.row,
      ...values,
      updatedAt: new Date(),
      updatedByEmail: by,
    };
    return Promise.resolve();
  }
}

function build() {
  const config = new ConfigService(env);
  const repository = new MemoryRepository();
  const cipher = new SecretsCipherService(config);
  const service = new PaymentSettingsService(config, repository, cipher);
  return { service, repository };
}

describe('PaymentSettingsService', () => {
  it('uses the .env values while nothing was saved on the panel', async () => {
    const { service } = build();
    await service.refresh();
    expect(service.stripeConfig()).toMatchObject({
      enabled: false,
      secretKey: 'sk_test_env1234',
    });
    expect(service.view().stripe.secretKey).toEqual({
      source: 'env',
      last4: '1234',
      live: false,
    });
    expect(service.view().woovi.appId.source).toBe('none');
    expect(service.checkoutDisplayName()).toBe('RGNotas');
  });

  it('a saved key wins over .env, is stored encrypted and never shown', async () => {
    const { service, repository } = build();
    await service.save(
      {
        stripeEnabled: true,
        stripeSecretKey: 'sk_live_panelABCD',
        stripeWebhookSecret: 'whsec_panel',
        wooviEnabled: true,
        wooviAppId: 'woovi-app-9876',
        wooviWebhookToken: 'token-with-16-characters',
        checkoutDisplayName: 'Minha Empresa',
      },
      'admin@example.com',
    );
    expect(repository.row.stripeSecretKeyEnc).not.toContain('sk_live');
    expect(repository.row.wooviAppIdEnc).not.toContain('woovi-app');
    expect(service.stripeConfig()).toMatchObject({
      enabled: true,
      secretKey: 'sk_live_panelABCD',
      platformWebhookSecret: 'whsec_panel',
    });
    expect(service.woovi.appId).toBe('woovi-app-9876');
    expect(service.woovi.enabled).toBe(true);
    expect(service.checkoutDisplayName()).toBe('Minha Empresa');
    const view = JSON.stringify(service.view());
    for (const secret of [
      'sk_live_panelABCD',
      'whsec_panel',
      'woovi-app-9876',
      'token-with-16-characters',
    ])
      expect(view).not.toContain(secret);
    expect(service.view().stripe.secretKey).toEqual({
      source: 'panel',
      last4: 'ABCD',
      live: true,
    });
    expect(service.view().updatedByEmail).toBe('admin@example.com');
  });

  it('an empty value removes the saved one and goes back to .env', async () => {
    const { service } = build();
    await service.save({ stripeSecretKey: 'sk_test_panel0000' }, null);
    await service.save({ stripeSecretKey: '' }, null);
    expect(service.stripeConfig().secretKey).toBe('sk_test_env1234');
  });

  it('a field left out keeps its saved value', async () => {
    const { service } = build();
    await service.save({ stripeSecretKey: 'sk_test_panel0000' }, null);
    await service.save({ stripeEnabled: true }, null);
    expect(service.stripeConfig().secretKey).toBe('sk_test_panel0000');
  });

  it('the Woovi view handed to the client follows later saves', async () => {
    const { service } = build();
    const handed = service.woovi;
    expect(handed.appId).toBe('');
    await service.save({ wooviAppId: 'later-app-id' }, null);
    expect(handed.appId).toBe('later-app-id');
  });

  it('keeps the last good snapshot when the database fails', async () => {
    const { service, repository } = build();
    await service.save({ stripeSecretKey: 'sk_test_panel0000' }, null);
    repository.failLoad = true;
    await expect(service.refresh()).resolves.toBeUndefined();
    expect(service.stripeConfig().secretKey).toBe('sk_test_panel0000');
  });

  it('an unreadable secret (changed encryption key) falls back to .env', async () => {
    const { service, repository } = build();
    repository.row = { ...repository.row, stripeSecretKeyEnc: 'not-cipher' };
    await service.refresh();
    expect(service.stripeConfig().secretKey).toBe('sk_test_env1234');
  });

  it('renewal notices: on with 7 and 1 days and 7 days of grace until the admin changes them', async () => {
    const { service, repository } = build();
    await service.refresh();
    expect(service.renewalNoticeConfig()).toEqual({
      enabled: true,
      days: [7, 1],
      graceDays: 7,
      suspendDays: 15,
    });
    expect(service.savedDisplayName()).toBeNull();
    await service.save(
      {
        renewalNoticesEnabled: false,
        renewalNoticeDays: '1, 10,3,3',
        paymentGraceDays: 3,
        nonpaymentSuspendDays: 0,
      },
      'admin@example.com',
    );
    expect(repository.row.renewalNoticeDays).toBe('10,3,1');
    expect(service.renewalNoticeConfig()).toEqual({
      enabled: false,
      days: [10, 3, 1],
      graceDays: 3,
      suspendDays: 0,
    });
    expect(service.view().renewalNotices.graceDays).toBe(3);
    expect(paymentGraceDays()).toBe(3);
    await service.save({ renewalNoticeDays: '0' }, null);
    expect(service.renewalNoticeConfig().days).toEqual([]);
    await service.save({ renewalNoticeDays: '' }, null);
    expect(service.renewalNoticeConfig().days).toEqual([7, 1]);
    setPaymentGraceDays(null);
  });
});

describe('parseNoticeDays', () => {
  it('keeps whole days from 1 to 60, largest first, at most 5', () => {
    expect(parseNoticeDays('7,1')).toEqual([7, 1]);
    expect(parseNoticeDays(' 3 , 99, x, 15,0 ')).toEqual([15, 3]);
    expect(parseNoticeDays('1,2,3,4,5,6')).toEqual([6, 5, 4, 3, 2]);
    expect(parseNoticeDays(null)).toEqual([7, 1]);
  });
});
