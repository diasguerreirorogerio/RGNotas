import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import { ScheduleChargeService } from '../application/schedule-charge.service';

/** Every 5 minutes, in the worker: the Pix charges of the scheduled notes already authorized. */
@Injectable()
export class ScheduleChargeCron {
  private readonly logger = new Logger(ScheduleChargeCron.name);

  constructor(private readonly charges: ScheduleChargeService) {}

  @Cron('*/5 * * * *', {
    name: 'invoice-schedule-charges',
    waitForCompletion: true,
  })
  async run(): Promise<void> {
    await observeScheduledTask('invoice_schedules.charges', async () => {
      const summary = await this.charges.runPending();
      if (summary.created + summary.skipped + summary.failed > 0)
        this.logger.log({ event: 'invoice_schedule_charges', ...summary });
    });
  }
}
