import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import { ReceivableRemindersService } from '../application/receivable-reminders.service';

/** Every day at 09:20 (São Paulo), in the worker: the reminders of the open receivables. */
@Injectable()
export class ReceivableRemindersScheduler {
  constructor(
    private readonly discovery: TenantWorkDiscovery,
    private readonly reminders: ReceivableRemindersService,
  ) {}

  @Cron('20 9 * * *', { timeZone: 'America/Sao_Paulo' })
  async handleDaily(): Promise<void> {
    await observeScheduledTask('receivables.reminders', () => this.run());
  }

  async run(): Promise<void> {
    await this.discovery.visit('receivable-reminders', async (tenantId) => {
      await this.reminders.remindTenant(tenantId);
    });
  }
}
