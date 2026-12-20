import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import { FreightNotesService } from '../application/freight-notes.service';
import { FreightNotesRepository } from '../domain/freight-note';

/**
 * Every hour (minute 37, São Paulo), in the worker: the CT-e of the companies that turned the
 * automatic search on, once the one-hour wait is over. Off by default; it only reads.
 */
@Injectable()
export class FreightNotesSyncScheduler {
  private readonly logger = new Logger(FreightNotesSyncScheduler.name);

  constructor(
    private readonly discovery: TenantWorkDiscovery,
    private readonly repository: FreightNotesRepository,
    private readonly freight: FreightNotesService,
  ) {}

  @Cron('37 * * * *', { timeZone: 'America/Sao_Paulo' })
  async handleHourly(): Promise<void> {
    await observeScheduledTask('freight-notes.sync', () => this.run());
  }

  async run(): Promise<void> {
    await this.discovery.visit('freight-notes-sync', async (tenantId) => {
      for (const scope of await this.repository.dueForAutoSync(
        tenantId,
        new Date(),
      )) {
        try {
          await this.freight.sync(scope);
        } catch (error) {
          // One company never stops the others; its page shows the state of the last run.
          const raw = (error as { response?: { code?: unknown } })?.response
            ?.code;
          const code =
            typeof raw === 'string' ? raw : ((error as Error)?.name ?? 'Error');
          this.logger.warn(`freight notes sync skipped for a company: ${code}`);
        }
      }
    });
  }
}
