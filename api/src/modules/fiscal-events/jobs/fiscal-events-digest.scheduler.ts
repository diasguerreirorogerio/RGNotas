import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import { ICompanyRepository } from '@/modules/company/domain/company.repository';
import { accountNotice } from '@/shared/events/account-notice.events';
import { ApplicationEventBus } from '@/shared/events/application-event-bus';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import {
  FiscalEventsRepository,
  type FiscalEventDigest,
} from '../domain/fiscal-event';

const DAY_MS = 86_400_000;

/** Whether the summary has anything to tell. An empty day sends no e-mail. */
export function hasNews(digest: FiscalEventDigest): boolean {
  return (
    digest.cancelledPurchases.length > 0 ||
    digest.correctedPurchases > 0 ||
    digest.deadlineSoon > 0 ||
    digest.rejectedIssued > 0 ||
    digest.searchStopped
  );
}

/** The São Paulo day of an instant, YYYY-MM-DD (no daylight saving time since 2019). */
export function saoPauloDay(now: Date): string {
  return new Date(now.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * Every morning at 8:05, in the worker: one e-mail per live company that turned the daily summary
 * on, about the last 24 hours (purchase notes cancelled or corrected, answers due in 15 days, events
 * of its own notes the SEFAZ refused, the automatic search stopped). Nothing is sent on a quiet
 * day. Reads only the database; it never asks the SEFAZ anything.
 */
@Injectable()
export class FiscalEventsDigestScheduler {
  private readonly logger = new Logger(FiscalEventsDigestScheduler.name);

  constructor(
    private readonly discovery: TenantWorkDiscovery,
    private readonly repository: FiscalEventsRepository,
    private readonly companies: ICompanyRepository,
    private readonly eventBus: ApplicationEventBus,
  ) {}

  /** Replaced in tests. */
  clock: () => Date = () => new Date();

  @Cron('5 8 * * *', { timeZone: 'America/Sao_Paulo' })
  async handle(): Promise<void> {
    await observeScheduledTask('fiscal-events.digest', () => this.run());
  }

  async run(): Promise<void> {
    const now = this.clock();
    const since = new Date(now.getTime() - DAY_MS);
    await this.discovery.visit('fiscal-events-digest', async (tenantId) => {
      for (const companyId of await this.repository.digestCompanies(tenantId)) {
        try {
          // Live only: a deleted or test company returns nothing.
          const company = await this.companies.findByIdAndTenantId(
            companyId,
            tenantId,
            'live',
          );
          if (!company) continue;
          const digest = await this.repository.digest(
            {
              tenantId,
              companyId,
              environment: 'live',
              sees: { nfe: true, nfse: true },
            },
            since,
            now,
          );
          if (!hasNews(digest)) continue;
          this.eventBus.publishBestEffort(
            accountNotice(tenantId, {
              kind: 'fiscal-events-digest',
              companyId,
              companyName: company.tradeName ?? company.legalName,
              day: saoPauloDay(now),
              ...digest,
            }),
          );
        } catch (error) {
          // One company never stops the others.
          this.logger.warn(
            `fiscal events digest skipped for a company: ${(error as Error)?.name ?? 'Error'}`,
          );
        }
      }
    });
  }
}
