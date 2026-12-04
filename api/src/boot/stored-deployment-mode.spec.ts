import { applyStoredDeploymentMode } from './stored-deployment-mode';

const base = { DATABASE_URL: 'postgres://x', NODE_ENV: 'production' };

describe('applyStoredDeploymentMode', () => {
  it('the mode saved in the admin wins over the .env, which is kept aside', () => {
    const env: NodeJS.ProcessEnv = { ...base, DEPLOYMENT_MODE: 'self_hosted' };
    applyStoredDeploymentMode(env, () => 'cloud\n');
    expect(env.DEPLOYMENT_MODE).toBe('cloud');
    expect(env.RGNOTAS_ENV_DEPLOYMENT_MODE).toBe('self_hosted');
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
