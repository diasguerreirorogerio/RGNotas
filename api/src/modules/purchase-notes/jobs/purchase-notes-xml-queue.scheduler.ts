import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import { PurchaseNotesService } from '../application/purchase-notes.service';
import { PurchaseNotesRepository } from '../domain/purchase-note';

/**
 * Every ten minutes, in the worker: the queue of full XML requests of the purchase notes. Each
 * queued note gets its Ciência da Operação (once) and a query by key, at most 20 per hour per
 * company, the limit of NT 2014.002. Only notes someone marked, or every new note of a company that
 * turned that on, are ever in the queue.
 */
@Injectable()
export class PurchaseNotesXmlQueueScheduler {
  private readonly logger = new Logger(PurchaseNotesXmlQueueScheduler.name);

  constructor(
    private readonly discovery: TenantWorkDiscovery,
    private readonly repository: PurchaseNotesRepository,
    private readonly notes: PurchaseNotesService,
  ) {}

  @Cron('*/10 * * * *', { timeZone: 'America/Sao_Paulo' })
  async handle(): Promise<void> {
    await observeScheduledTask('purchase-notes.xml-queue', () => this.run());
  }

  async run(): Promise<void> {
    await this.discovery.visit('purchase-notes-xml-queue', async (tenantId) => {
      for (const scope of await this.repository.scopesWithXmlQueue(tenantId)) {
        try {
          await this.notes.processXmlQueue(scope);
        } catch (error) {
          // One company never stops the others; its notes keep their place in the queue.
          const raw = (error as { response?: { code?: unknown } })?.response
            ?.code;
          const code =
            typeof raw === 'string' ? raw : ((error as Error)?.name ?? 'Error');
          this.logger.warn(
            `purchase notes xml queue skipped for a company: ${code}`,
          );
        }
      }
    });
  }
}
