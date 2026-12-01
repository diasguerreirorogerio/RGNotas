import { metrics } from '@opentelemetry/api';

const meter = metrics.getMeter('rgnotas.fiscal');
const pipelineDuration = meter.createHistogram(
  'rgnotas.fiscal.pipeline.duration',
  { unit: 's' },
);
const stepDuration = meter.createHistogram('rgnotas.fiscal.step.duration', {
  unit: 's',
});
const stepFailed = meter.createCounter('rgnotas.fiscal.step.failed.total');
const stepSkipped = meter.createCounter('rgnotas.fiscal.step.skipped.total');
const dpsValidationFailed = meter.createCounter(
  'rgnotas.fiscal.dps.validation.failed.total',
);
const reconciliationMismatch = meter.createCounter(
  'rgnotas.fiscal.reconciliation.mismatch.total',
);
const calculateTotal = meter.createCounter('rgnotas.fiscal.calculate.total');
const calculateDuration = meter.createHistogram(
  'rgnotas.fiscal.calculate.duration',
  { unit: 's' },
);
const authorizationFailed = metrics
  .getMeter('rgnotas.nfse')
  .createCounter('rgnotas.nfse.authorization.failed.total');

export function recordFiscalStep(
  step: string,
  status: 'applied' | 'skipped' | 'failed',
  durationMs: number,
  errorCode?: string,
): void {
  stepDuration.record(durationMs / 1000, { step, status });
  if (status === 'failed')
    stepFailed.add(1, { step, code: errorCode ?? 'unknown' });
  if (status === 'skipped') stepSkipped.add(1, { step });
}

export function recordFiscalPipeline(ok: boolean, durationMs: number): void {
  pipelineDuration.record(durationMs / 1000, { ok: String(ok) });
}

/** The code must be a stable DPS error code, never free text. */
export function recordDpsValidationFailure(code: string): void {
  dpsValidationFailed.add(1, { code });
}

export function recordAuthorizationFailure(code: string): void {
  authorizationFailed.add(1, { code });
}

export function recordReconciliationMismatch(tenantId: string): void {
  reconciliationMismatch.add(1, { tenantId });
}

export function recordCalculate(
  status: 'ready' | 'blocked' | 'error',
  durationMs: number,
): void {
  calculateTotal.add(1, { status });
  calculateDuration.record(Math.max(durationMs, 0) / 1000, { status });
}
