import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import type { LockPort } from '@/infra/redis/lock.port';
import { LOCK_PORT } from '@/infra/redis/redis.constants';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import {
  RenewalInvoiceService,
  type RenewalSendResult,
} from '../application/renewal-invoice.service';
import { brtDay } from '../domain/renewal-invoice';

const HOUR_MS = 3_600_000;

/**
 * Daily at 08:40 (São Paulo), with a catch-up at 14:40: the renewal invoice of each paid plan
 * near its due date. The ledger keys each notice by due date and stage, so both runs, a rerun or a
 * second worker never send it twice.
 */
@Injectable()
export class RenewalNoticesScheduler {
  private readonly logger = new Logger(RenewalNoticesScheduler.name);

  constructor(
    private readonly discovery: TenantWorkDiscovery,
    private readonly invoices: RenewalInvoiceService,
    @Inject(LOCK_PORT) private readonly locks: LockPort,
  ) {}

  @Cron('40 8,14 * * *', {
    timeZone: 'America/Sao_Paulo',
    waitForCompletion: true,
  })
  async handle(): Promise<void> {
    await observeScheduledTask('billing.renewal-notices', () =>
      this.run(new Date()),
    );
  }

  async run(
    now: Date,
  ): Promise<Partial<Record<RenewalSendResult | 'failed', number>>> {
    const counts: Partial<Record<RenewalSendResult | 'failed', number>> = {};
    const turn = await this.locks.acquire(
      `billing:renewal-notices:${brtDay(now)}:${now.toISOString().slice(0, 13)}`,
      { ttlMs: 2 * HOUR_MS },
    );
    if (!turn) return counts;
    await this.discovery.visit('renewal-notices', async (tenantId) => {
      let result: RenewalSendResult | 'failed';
      try {
        result = await this.invoices.sendNotice(tenantId, now);
      } catch (error) {
        result = 'failed';
        this.logger.warn({
          event: 'renewal_notice_failed',
          tenantId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      counts[result] = (counts[result] ?? 0) + 1;
    });
    this.logger.log({ event: 'renewal_notices_pass_done', ...counts });
    return counts;
  }
}
