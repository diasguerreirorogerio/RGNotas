import { parseEnvConfig } from './env.schema';

describe('NF-e environment configuration', () => {
  it('is homologation-only and on SEFAZ by default', () => {
    const env = parseEnvConfig({ NODE_ENV: 'test' });
    expect(env.NFE_PRODUCTION_ENABLED).toBe(false);
    expect(env.NFE_TEST_PROVIDER).toBe('sefaz');
    expect(env.NFE_SEFAZ_TIMEOUT_MS).toBe(30000);
  });

  it('accepts the flags and the simulator', () => {
    const env = parseEnvConfig({
      NODE_ENV: 'test',
      NFE_PRODUCTION_ENABLED: '1',
      NFE_TEST_PROVIDER: 'fake',
      NFE_SEFAZ_TIMEOUT_MS: '5000',
    });
    expect(env).toMatchObject({
      NFE_PRODUCTION_ENABLED: true,
      NFE_TEST_PROVIDER: 'fake',
      NFE_SEFAZ_TIMEOUT_MS: 5000,
    });
  });

  it('rejects an unknown provider', () => {
    expect(() =>
      parseEnvConfig({ NODE_ENV: 'test', NFE_TEST_PROVIDER: 'sefin' }),
    ).toThrow();
  });

  it('takes the CBS of 2027 as a percent, empty meaning not published', () => {
    expect(
      parseEnvConfig({ NODE_ENV: 'test', NFE_GIBSCBS_PCBS_2027: '' })
        .NFE_GIBSCBS_PCBS_2027,
    ).toBeUndefined();
    expect(
      parseEnvConfig({ NODE_ENV: 'test', NFE_GIBSCBS_PCBS_2027: '11.2' })
        .NFE_GIBSCBS_PCBS_2027,
    ).toBe('11.2');
    expect(() =>
      parseEnvConfig({ NODE_ENV: 'test', NFE_GIBSCBS_PCBS_2027: '11,2' }),
    ).toThrow();
    expect(() =>
      parseEnvConfig({ NODE_ENV: 'test', NFE_GIBSCBS_PCBS_2027: '0.112' }),
    ).toThrow();
  });
});
