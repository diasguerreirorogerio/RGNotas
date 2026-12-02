import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { parseEnvConfig } from './env.schema';

// The production example with its placeholders filled, as in weekly-summary-env.spec.ts.
const base = Object.fromEntries(
  Object.entries(
    parseEnv(
      readFileSync(join(__dirname, '../../../../deploy/.env.example'), 'utf8'),
    ),
  ).map(([key, value]) => [
    key,
    /<.*>/.test(value ?? '')
      ? key.endsWith('ENDPOINT')
        ? 'https://s3.example.com'
        : 'x'.repeat(40)
      : value,
  ]),
);
const env = (extra: Record<string, string | undefined> = {}) => {
  const raw: Record<string, string | undefined> = {
    ...base,
    NODE_ENV: 'production',
    SECRETS_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    DATABASE_URL: 'postgresql://runtime:pw@postgres:5432/rgnotas_dev',
    REDIS_URL: 'redis://redis:6379',
    ...extra,
  };
  for (const key of Object.keys(raw))
    if (raw[key] === undefined) delete raw[key];
  return () => parseEnvConfig(raw);
};

describe('email transport environment', () => {
  it('defaults to resend, port 25 and no TLS flags', () => {
    const config = env()();
    expect(config.EMAIL_TRANSPORT).toBe('resend');
    expect(config.SMTP_PORT).toBe(25);
    expect(config.SMTP_SECURE).toBe(false);
    expect(config.SMTP_IGNORE_TLS).toBe(false);
  });

  it('requires RESEND_API_KEY in production with resend', () => {
    expect(env({ RESEND_API_KEY: undefined })).toThrow(/RESEND_API_KEY/);
  });

  it('requires SMTP_HOST (and not RESEND_API_KEY) in production with smtp', () => {
    expect(env({ EMAIL_TRANSPORT: 'smtp', RESEND_API_KEY: undefined })).toThrow(
      /SMTP_HOST/,
    );
    const config = env({
      EMAIL_TRANSPORT: 'smtp',
      RESEND_API_KEY: undefined,
      SMTP_HOST: 'postfix',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_IGNORE_TLS: 'true',
    })();
    expect(config.SMTP_HOST).toBe('postfix');
    expect(config.SMTP_PORT).toBe(587);
    expect(config.SMTP_IGNORE_TLS).toBe(true);
  });

  it('rejects an unknown transport', () => {
    expect(env({ EMAIL_TRANSPORT: 'sendmail' })).toThrow(/EMAIL_TRANSPORT/);
  });
});
