import { Module } from '@nestjs/common';
import { PaymentSettingsModule } from '@/modules/payment-settings/payment-settings.module';
import { PlanCatalogModule } from '@/modules/plans/plan-catalog.module';
import { IS_SELF_HOSTED } from '@/shared/deployment-mode';
import { PlatformPlansService } from './application/platform-plans.service';
import { PlatformPlansController } from './http/platform-plans.controller';
import { PlatformPlansReadRepository } from './infra/read/platform-plans.read-repository';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [PlatformAdminCoreModule, PaymentSettingsModule, PlanCatalogModule],
  // Self-hosted has no billing: nothing is sold (404).
  controllers: IS_SELF_HOSTED ? [] : [PlatformPlansController],
  providers: [PlatformPlansService, PlatformPlansReadRepository],
})
export class PlatformPlansModule {}
