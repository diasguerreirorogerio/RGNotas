import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { observeScheduledTask } from '@/shared/observability/scheduled-task-telemetry';
import { EmailLogStore } from '../infra/email-log.store';

/** Daily purge of the e-mail log: Admin → E-mails keeps the last 30 days. */
@Injectable()
export class EmailLogRetentionScheduler {
  constructor(private readonly log: EmailLogStore) {}

  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async handleDaily(): Promise<void> {
    await observeScheduledTask('email-log.retention', () => this.log.prune());
  }
}
