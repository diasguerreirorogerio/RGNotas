import { EMPTY_PAYMENT_SETTINGS } from '../domain/payment-settings';
import { DeploymentModeWatcher } from './deployment-mode-watcher.service';

function setup(saved: 'cloud' | 'self_hosted' | null, fails = false) {
  const repo = {
    load: jest.fn(async () => {
      if (fails) throw new Error('db down');
      return { ...EMPTY_PAYMENT_SETTINGS, deploymentMode: saved };
    }),
  };
  const stop = jest.fn();
  return {
    stop,
    watcher: new DeploymentModeWatcher(repo as never, stop, 'self_hosted'),
  };
}

describe('DeploymentModeWatcher', () => {
  it('stops the process once when the saved mode differs from the running one', async () => {
    const f = setup('cloud');
    await expect(f.watcher.check()).resolves.toBe(true);
    await expect(f.watcher.check()).resolves.toBe(true);
    expect(f.stop).toHaveBeenCalledTimes(1);
  });

  it('does not restart into a saved mode that startup refused (it would loop)', async () => {
    process.env.RGNOTAS_BLOCKED_DEPLOYMENT_MODE = 'cloud:STRIPE_SECRET_KEY';
    try {
      const f = setup('cloud');
      await expect(f.watcher.check()).resolves.toBe(false);
      expect(f.stop).not.toHaveBeenCalled();
    } finally {
      delete process.env.RGNOTAS_BLOCKED_DEPLOYMENT_MODE;
    }
  });

  it('keeps running with the same mode, no saved mode, or no database', async () => {
    for (const f of [setup('self_hosted'), setup(null), setup('cloud', true)]) {
      await expect(f.watcher.check()).resolves.toBe(false);
      expect(f.stop).not.toHaveBeenCalled();
    }
  });
});
