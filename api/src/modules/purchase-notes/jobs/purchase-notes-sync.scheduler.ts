import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import { PurchaseNotesService } from '../application/purchase-notes.service';
import { PurchaseNotesRepository } from '../domain/purchase-note';

/**
 * Every hour (minute 17, São Paulo), in the worker: the purchase notes of the companies that turned
 * the automatic search on, once the one-hour wait the SEFAZ asked for is over. Off by default (each
 * company turns it on); only reads summaries, it never registers a ciência nor imports anything.
 */
@Injectable()
export class PurchaseNotesSyncScheduler {
  private readonly logger = new Logger(PurchaseNotesSyncScheduler.name);

  constructor(
    private readonly discovery: TenantWorkDiscovery,
    private readonly repository: PurchaseNotesRepository,
    private readonly notes: PurchaseNotesService,
  ) {}

  @Cron('17 * * * *', { timeZone: 'America/Sao_Paulo' })
  async handleHourly(): Promise<void> {
    await observeScheduledTask('purchase-notes.sync', () => this.run());
  }

  async run(): Promise<void> {
    await this.discovery.visit('purchase-notes-sync', async (tenantId) => {
      const scopes = await this.repository.dueForAutoSync(tenantId, new Date());
      for (const scope of scopes) {
        try {
          await this.notes.sync(scope);
        } catch (error) {
          // One company never stops the others; its own page shows the state of the last run.
          const raw = (error as { response?: { code?: unknown } })?.response
            ?.code;
          const code =
            typeof raw === 'string' ? raw : ((error as Error)?.name ?? 'Error');
          this.logger.warn(
            `purchase notes sync skipped for a company: ${code}`,
          );
        }
      }
    });
  }
}
