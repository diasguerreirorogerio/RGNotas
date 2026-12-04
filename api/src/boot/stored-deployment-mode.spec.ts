import { applyStoredDeploymentMode } from './stored-deployment-mode';

const base = { DATABASE_URL: 'postgres://x', NODE_ENV: 'production' };

describe('applyStoredDeploymentMode', () => {
  it('the mode saved in the admin wins over the .env, which is kept aside', () => {
    const env: NodeJS.ProcessEnv = { ...base, DEPLOYMENT_MODE: 'self_hosted' };
    const issues = jest.fn(() => []);
    applyStoredDeploymentMode(env, () => 'cloud\n', issues);
    expect(issues).toHaveBeenCalledWith(env, 'cloud');
    expect(env.DEPLOYMENT_MODE).toBe('cloud');
    expect(env.RGNOTAS_ENV_DEPLOYMENT_MODE).toBe('self_hosted');
    expect(env.RGNOTAS_BLOCKED_DEPLOYMENT_MODE).toBeUndefined();
  });

  it('keeps the .env mode when the saved one cannot start with this .env', () => {
    const env: NodeJS.ProcessEnv = { ...base, DEPLOYMENT_MODE: 'self_hosted' };
    const stderr = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    applyStoredDeploymentMode(
      env,
      () => 'cloud',
      () => ['STRIPE_SECRET_KEY', 'STRIPE_PLATFORM_WEBHOOK_SECRET'],
    );
    expect(env.DEPLOYMENT_MODE).toBe('self_hosted');
    expect(env.RGNOTAS_BLOCKED_DEPLOYMENT_MODE).toBe(
      'cloud:STRIPE_SECRET_KEY,STRIPE_PLATFORM_WEBHOOK_SECRET',
    );
    const line = String(stderr.mock.calls[0][0]);
    expect(line).toContain('stored_deployment_mode_rejected');
    expect(line).toContain('STRIPE_SECRET_KEY');
    stderr.mockRestore();
  });

  it('checks the real .env rules by default: cloud without Stripe keys starts', () => {
    const env: NodeJS.ProcessEnv = {
      DATABASE_URL: 'postgres://x',
      NODE_ENV: 'development',
      DEPLOYMENT_MODE: 'self_hosted',
      REDIS_URL: 'redis://r',
      AUTH_JWT_SECRET: 'jwt-secret-at-least-thirty-two-characters',
      AUTH_CSRF_SIGNING_SECRET: 'csrf-secret-at-least-thirty-two-characters',
      PUBLIC_CUSTOMER_SESSION_HMAC_SECRET:
        'session-secret-at-least-thirty-two-characters',
      SECRETS_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    };
    applyStoredDeploymentMode(env, () => 'cloud');
    expect(env.RGNOTAS_BLOCKED_DEPLOYMENT_MODE).toBeUndefined();
    expect(env.DEPLOYMENT_MODE).toBe('cloud');
  });

  it('keeps the .env mode when nothing is saved, or the value is unknown', () => {
    for (const saved of ['', 'other']) {
      const env: NodeJS.ProcessEnv = {
        ...base,
        DEPLOYMENT_MODE: 'self_hosted',
      };
      applyStoredDeploymentMode(env, () => saved);
      expect(env.DEPLOYMENT_MODE).toBe('self_hosted');
    }
  });

  it('starts with the .env mode when the database cannot be read', () => {
    const env: NodeJS.ProcessEnv = { ...base, DEPLOYMENT_MODE: 'self_hosted' };
    const stderr = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    applyStoredDeploymentMode(env, () => {
      throw new Error('ECONNREFUSED');
    });
    expect(env.DEPLOYMENT_MODE).toBe('self_hosted');
    expect(String(stderr.mock.calls[0][0])).toContain(
      'stored_deployment_mode_unreadable',
    );
    stderr.mockRestore();
  });

  it('does nothing in tests or without a database', () => {
    const read = jest.fn(() => 'cloud');
    applyStoredDeploymentMode({ ...base, NODE_ENV: 'test' }, read);
    applyStoredDeploymentMode({ NODE_ENV: 'production' }, read);
    expect(read).not.toHaveBeenCalled();
  });
});
