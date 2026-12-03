import { Module } from '@nestjs/common';
import { BillingCoreModule } from './billing-core.module';
import { BillingUsageModule } from './billing-usage.module';
import { PlanGrantEndingScheduler } from './jobs/plan-grant-ending.scheduler';

/** Worker only (cloud): warns before a plan given at no charge ends. */
@Module({
  imports: [BillingUsageModule, BillingCoreModule],
  providers: [PlanGrantEndingScheduler],
})
export class PlanGrantNoticesModule {}
