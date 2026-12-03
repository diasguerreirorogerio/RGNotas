import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { ApplicationEventBus } from '@/shared/events/application-event-bus';
import { accountNotice } from '@/shared/events/account-notice.events';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import { BillingRepository } from '../domain/billing.repository';
import { PaymentOpsAlert } from '../domain/payment-ops-alert';

const DAY_MS = 86_400_000;

/** 7 days before the end, then 1 day before. */
export function grantStage(until: Date, now: number): 7 | 1 {
  return until.getTime() - now <= DAY_MS ? 1 : 7;
}

/**
 * Daily: a plan given at no charge that ends within 7 days. The account owners get an e-mail
 * (7 days and 1 day before) and the platform operators a list, with the way to extend it.
 */
@Injectable()
export class PlanGrantEndingScheduler {
  private readonly logger = new Logger(PlanGrantEndingScheduler.name);

  constructor(
    private readonly discovery: TenantWorkDiscovery,
    private readonly billing: BillingRepository,
    private readonly events: ApplicationEventBus,
    private readonly ops: PaymentOpsAlert,
    private readonly config: ConfigService,
  ) {}

  // 08:20 in São Paulo.
  @Cron('20 11 * * *', { waitForCompletion: true })
  async run(): Promise<void> {
    await observeScheduledTask('billing.plan-grant-ending', () =>
      this.warn(new Date()),
    );
  }

  async warn(now: Date): Promise<void> {
    const ending: Array<[string, string]> = [];
    await this.discovery.visit('plan-grant-ending', async (tenantId) => {
      try {
        await runWithTenant(tenantId, async () => {
          const { plan, billing } = await this.billing.current(tenantId, now);
          const until = billing?.complimentaryUntil;
          if (!billing?.complimentarySince || !until) return;
          if (until.getTime() <= now.getTime()) return;
          if (until.getTime() - now.getTime() > 7 * DAY_MS) return;
          this.events.publishBestEffort(
            accountNotice(tenantId, {
              kind: 'plan-grant-ending',
              plan: plan.name,
              until,
              stage: grantStage(until, now.getTime()),
            }),
          );
          ending.push([
            `${plan.name} até ${until.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
            `conta ${tenantId}`,
          ]);
        });
      } catch (error) {
        this.logger.warn({
          event: 'plan_grant_ending_failed',
          tenantId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });
    if (ending.length === 0) return;
    await this.ops.notify({
      title:
        ending.length === 1
          ? 'Um plano cedido termina em até 7 dias'
          : `${ending.length} planos cedidos terminam em até 7 dias`,
      explanation: `Para prorrogar, abra Admin → Cobrança (${this.adminUrl()}) e use Prorrogar 30 dias. Sem prorrogação a conta deixa de ter o plano na data.`,
      rows: ending,
    });
  }

  private adminUrl(): string {
    const base = (this.config.get<string>('APP_URL') ?? '')
      .replace(/\/+$/, '')
      .replace(/\/app$/, '');
    return `${base}/app/admin/billing`;
  }
}
