import { metrics } from '@opentelemetry/api';

const meter = metrics.getMeter('rgnotas.security');
const authCounter = meter.createCounter('rgnotas.auth.events.total');
const csrfCounter = meter.createCounter('rgnotas.auth.csrf.failures.total');
const humanCounter = meter.createCounter(
  'rgnotas.security.human_proof.events.total',
);
const authLoginStageDuration = meter.createHistogram(
  'rgnotas.auth.session_login.stage.duration',
  { unit: 's' },
);
const authContextCacheCounter = meter.createCounter(
  'rgnotas.auth.context_cache.events.total',
);
const otpCounter = meter.createCounter('rgnotas.security.otp.events.total');

export const recordAuthEvent = (event: string, reason?: string) =>
  authCounter.add(1, { event, ...(reason ? { reason } : {}) });

export const recordCsrfFailure = (reason: string) =>
  csrfCounter.add(1, { reason });

export const recordHumanProofEvent = (
  event: string,
  action: string,
  productKey?: string,
) =>
  humanCounter.add(1, {
    event,
    action,
    ...(productKey ? { product: productKey } : {}),
  });

export const recordAuthLoginStageDuration = (
  stage: string,
  durationMs: number,
  status: 'ok' | 'error' = 'ok',
) => authLoginStageDuration.record(durationMs / 1000, { stage, status });

export const recordAuthContextCacheEvent = (
  event: 'hit' | 'miss' | 'set' | 'invalidate' | 'error',
  operation?: string,
) =>
  authContextCacheCounter.add(1, {
    event,
    ...(operation ? { operation } : {}),
  });

export const recordOtpEvent = (
  event: string,
  channel?: string,
  purpose?: string,
  audience?: string,
) =>
  otpCounter.add(1, {
    event,
    ...(channel ? { channel } : {}),
    ...(purpose ? { purpose } : {}),
    ...(audience ? { audience } : {}),
  });
