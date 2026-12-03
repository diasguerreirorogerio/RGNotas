import { Module } from '@nestjs/common';
import { AppRedisModule } from '@/infra/redis/redis.module';
import { RenewalInvoicesModule } from './renewal-invoices.module';
import { RenewalNoticesScheduler } from './jobs/renewal-notices.scheduler';

/** Worker only (cloud): the daily renewal invoices. */
@Module({
  imports: [AppRedisModule, RenewalInvoicesModule],
  providers: [RenewalNoticesScheduler],
})
export class RenewalNoticesModule {}
