import { Module } from '@nestjs/common';
import { CouponsModule } from '@/modules/coupons/coupons.module';
import { IS_SELF_HOSTED } from '@/shared/deployment-mode';
import { PlatformCouponsService } from './application/platform-coupons.service';
import { PlatformCouponsController } from './http/platform-coupons.controller';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [PlatformAdminCoreModule, CouponsModule],
  // Self-hosted has no billing: nothing is sold (404).
  controllers: IS_SELF_HOSTED ? [] : [PlatformCouponsController],
  providers: [PlatformCouponsService],
})
export class PlatformCouponsModule {}
