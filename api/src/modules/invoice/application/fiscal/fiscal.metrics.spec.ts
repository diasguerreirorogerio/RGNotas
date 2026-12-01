import { metrics } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
class InMemoryMetricReader extends MetricReader {
  protected onShutdown(): Promise<void> {
    return Promise.resolve();
  }

  protected onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
}

describe('fiscal, RTC and outbox metric contract', () => {
  it('exports names, scopes, seconds and stable attributes', async () => {
    const reader = new InMemoryMetricReader();
    const provider = new MeterProvider({ readers: [reader] });
    expect(metrics.setGlobalMeterProvider(provider)).toBe(true);
    try {
      const {
        recordAuthorizationFailure,
        recordDpsValidationFailure,
        recordCalculate,
        recordReconciliationMismatch,
      } =
        jest.requireActual<typeof import('./fiscal.metrics')>(
          './fiscal.metrics',
        );
      const { OtelPipelineObserver } = jest.requireActual<
        typeof import('./pipeline-observer')
      >('./pipeline-observer');
      const {
        recordRtcCalculationDuration,
        recordRtcCalculationFailure,
        recordRtcCalculatorLatency,
      } = jest.requireActual<
        typeof import('../../infra/fiscal/rtc/rtc.metrics')
      >('../../infra/fiscal/rtc/rtc.metrics');
      const {
        recordOutboxDead,
        recordOutboxFailure,
        recordOutboxLatency,
        recordOutboxPendingAge,
        recordOutboxPublished,
      } = jest.requireActual<
        typeof import('../../observability/outbox.metrics')
      >('../../observability/outbox.metrics');

      const observer = new OtelPipelineObserver({
        invoiceId: 'invoice-1',
        companyId: 'company-1',
      });
      observer.stepFinished(
        'classify',
        'failed',
        250,
        'CLASSIFICATION_MISSING',
      );
      observer.stepFinished('rtc', 'skipped', 5);
      observer.pipelineFinished(false, 500);
      recordDpsValidationFailure('DPS_SCHEMA_INVALID');
      recordAuthorizationFailure('ISSUE_REJECTED');
      recordReconciliationMismatch('tenant-1');
      recordCalculate('ready', 100);
      recordCalculate('blocked', 200);
      recordCalculate('error', 300);
      recordRtcCalculationDuration(0.3, 'ok');
      recordRtcCalculationFailure('timeout');
      recordRtcCalculatorLatency(0.2, '/calculadora/regime-geral');
      recordOutboxPublished('invoice.emit');
      recordOutboxFailure('invoice.emit');
      recordOutboxDead('invoice.emit');
      recordOutboxLatency('invoice.emit', 0.1);
      recordOutboxPendingAge(100);

      const { resourceMetrics } = await reader.collect();
      const exported = resourceMetrics.scopeMetrics.flatMap((scope) =>
        scope.metrics.map((metric) => ({ scope: scope.scope.name, metric })),
      );
      const contracts = [
        ['rgnotas.fiscal.pipeline.duration', 'rgnotas.fiscal', { ok: 'false' }],
        [
          'rgnotas.fiscal.step.duration',
          'rgnotas.fiscal',
          { step: 'classify', status: 'failed' },
        ],
        [
          'rgnotas.fiscal.step.failed.total',
          'rgnotas.fiscal',
          { step: 'classify', code: 'CLASSIFICATION_MISSING' },
        ],
        [
          'rgnotas.fiscal.step.skipped.total',
          'rgnotas.fiscal',
          { step: 'rtc' },
        ],
        [
          'rgnotas.fiscal.dps.validation.failed.total',
          'rgnotas.fiscal',
          { code: 'DPS_SCHEMA_INVALID' },
        ],
        [
          'rgnotas.nfse.authorization.failed.total',
          'rgnotas.nfse',
          { code: 'ISSUE_REJECTED' },
        ],
        [
          'rgnotas.fiscal.reconciliation.mismatch.total',
          'rgnotas.fiscal',
          { tenantId: 'tenant-1' },
        ],
        [
          'rgnotas.fiscal.calculate.total',
          'rgnotas.fiscal',
          { status: 'ready' },
        ],
        [
          'rgnotas.fiscal.calculate.total',
          'rgnotas.fiscal',
          { status: 'blocked' },
        ],
        [
          'rgnotas.fiscal.calculate.total',
          'rgnotas.fiscal',
          { status: 'error' },
        ],
        [
          'rgnotas.fiscal.calculate.duration',
          'rgnotas.fiscal',
          { status: 'ready' },
        ],
        ['rgnotas.rtc.calculation.duration', 'rgnotas.rtc', { outcome: 'ok' }],
        [
          'rgnotas.rtc.calculation.failed.total',
          'rgnotas.rtc',
          { reason: 'timeout' },
        ],
        [
          'rgnotas.rtc.request.duration',
          'rgnotas.rtc',
          { path: '/calculadora/regime-geral' },
        ],
        [
          'rgnotas.outbox.published.total',
          'rgnotas.outbox',
          { type: 'invoice.emit' },
        ],
        [
          'rgnotas.outbox.publish.failed.total',
          'rgnotas.outbox',
          { type: 'invoice.emit' },
        ],
        [
          'rgnotas.outbox.dead.total',
          'rgnotas.outbox',
          { type: 'invoice.emit' },
        ],
        [
          'rgnotas.outbox.claim_to_publish.duration',
          'rgnotas.outbox',
          { type: 'invoice.emit' },
        ],
        ['rgnotas.outbox.pending.oldest_age', 'rgnotas.outbox', {}],
      ] as const;
      for (const [name, scope, attributes] of contracts) {
        const found = exported.find(
          ({ metric }) => metric.descriptor.name === name,
        );
        expect(found?.scope).toBe(scope);
        expect(found?.metric.dataPoints).toEqual(
          expect.arrayContaining([expect.objectContaining({ attributes })]),
        );
        if (name.endsWith('.duration') || name.endsWith('.oldest_age')) {
          expect(found?.metric.descriptor.unit).toBe('s');
        }
      }
      expect(
        exported.some(({ metric }) =>
          metric.descriptor.name.startsWith('greenflow.'),
        ),
      ).toBe(false);
    } finally {
      await provider.shutdown();
      metrics.disable();
    }
  });
});
