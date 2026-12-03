import { Module } from '@nestjs/common';
import { PaymentSettingsModule } from '@/modules/payment-settings/payment-settings.module';
import { IS_SELF_HOSTED } from '@/shared/deployment-mode';
import { PlatformPaymentSettingsService } from './application/platform-payment-settings.service';
import { PlatformPaymentSettingsController } from './http/platform-payment-settings.controller';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [PlatformAdminCoreModule, PaymentSettingsModule],
  // Self-hosted has no billing: there is nothing to configure (404).
  controllers: IS_SELF_HOSTED ? [] : [PlatformPaymentSettingsController],
  providers: [PlatformPaymentSettingsService],
})
export class PlatformPaymentSettingsModule {}
