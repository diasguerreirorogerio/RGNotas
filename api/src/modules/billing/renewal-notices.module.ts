import { Module } from '@nestjs/common';
import { AppRedisModule } from '@/infra/redis/redis.module';
import { RenewalInvoicesModule } from './renewal-invoices.module';
import { RenewalNoticesScheduler } from './jobs/renewal-notices.scheduler';
import { NonpaymentScheduler } from './jobs/nonpayment.scheduler';

/** Worker only (cloud): the daily renewal invoices and the unpaid plans. */
@Module({
  imports: [AppRedisModule, RenewalInvoicesModule],
  providers: [RenewalNoticesScheduler, NonpaymentScheduler],
})
export class RenewalNoticesModule {}
