import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import type { LockPort } from '@/infra/redis/lock.port';
import { LOCK_PORT } from '@/infra/redis/redis.constants';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import { TenantSuspensionService } from '@/modules/auth/infra/tenant-suspension.service';
import {
  NonpaymentService,
  type NonpaymentResult,
} from '../application/nonpayment.service';
import { brtDay } from '../domain/renewal-invoice';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * Unpaid plans. Daily at 08:50 (São Paulo), with a catch-up at 14:50, right after the renewal
 * invoices: the paused and warning e-mails and the suspensions. Every 10 minutes: the accounts
 * suspended for nonpayment that paid in the meantime (the card processor's report, a payment
 * confirmed by hand) are reactivated.
 */
@Injectable()
export class NonpaymentScheduler {
  private readonly logger = new Logger(NonpaymentScheduler.name);

  constructor(
    private readonly discovery: TenantWorkDiscovery,
    private readonly nonpayment: NonpaymentService,
    private readonly suspensions: TenantSuspensionService,
    @Inject(LOCK_PORT) private readonly locks: LockPort,
  ) {}

  @Cron('50 8,14 * * *', {
    timeZone: 'America/Sao_Paulo',
    waitForCompletion: true,
  })
  async handle(): Promise<void> {
    await observeScheduledTask('billing.nonpayment', () =>
      this.run(new Date()),
    );
  }

  @Cron('*/10 * * * *', { waitForCompletion: true })
  async handleReactivations(): Promise<void> {
    await observeScheduledTask('billing.nonpayment-reactivation', () =>
      this.reactivate(new Date()),
    );
  }

  async run(
    now: Date,
  ): Promise<Partial<Record<NonpaymentResult | 'failed', number>>> {
    const counts: Partial<Record<NonpaymentResult | 'failed', number>> = {};
    const turn = await this.locks.acquire(
      `billing:nonpayment:${brtDay(now)}:${now.toISOString().slice(0, 13)}`,
      { ttlMs: 2 * HOUR_MS },
    );
    if (!turn) return counts;
    await this.discovery.visit('nonpayment', async (tenantId) => {
      let result: NonpaymentResult | 'failed';
      try {
        result = await this.nonpayment.process(tenantId, now);
      } catch (error) {
        result = 'failed';
        this.logger.warn({
          event: 'nonpayment_pass_failed',
          tenantId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      counts[result] = (counts[result] ?? 0) + 1;
    });
    this.logger.log({ event: 'nonpayment_pass_done', ...counts });
    return counts;
  }

  /** How many accounts were reactivated. */
  async reactivate(now: Date): Promise<number> {
    await this.suspensions.refresh();
    const suspended = this.suspensions.suspendedForNonpayment();
    if (suspended.length === 0) return 0;
    const turn = await this.locks.acquire(
      `billing:nonpayment-reactivation:${now.toISOString().slice(0, 15)}`,
      { ttlMs: 9 * MINUTE_MS },
    );
    if (!turn) return 0;
    let lifted = 0;
    for (const tenantId of suspended) {
      try {
        if (
          await runWithTenant(tenantId, () =>
            this.nonpayment.reactivateIfSettled(tenantId, now),
          )
        )
          lifted += 1;
      } catch (error) {
        this.logger.warn({
          event: 'nonpayment_reactivation_failed',
          tenantId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return lifted;
  }
}
