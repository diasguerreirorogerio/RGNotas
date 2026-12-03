import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { BillingUsageModule } from '@/modules/billing/billing-usage.module';
import { IS_SELF_HOSTED } from '@/shared/deployment-mode';
import { PlatformPlanGrantService } from './application/platform-plan-grant.service';
import { PlatformPlanGrantController } from './http/platform-plan-grant.controller';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [PlatformAdminCoreModule, BillingUsageModule, AuthModule],
  // Self-hosted has no billing: every account already has the unlimited plan (404).
  controllers: IS_SELF_HOSTED ? [] : [PlatformPlanGrantController],
  providers: [PlatformPlanGrantService],
})
export class PlatformPlanGrantModule {}
