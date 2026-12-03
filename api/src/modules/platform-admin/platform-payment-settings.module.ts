import { Module } from '@nestjs/common';
import { PaymentSettingsModule } from '@/modules/payment-settings/payment-settings.module';
import { BillingCoreModule } from '@/modules/billing/billing-core.module';
import { PlatformPixKeyPaymentsReadRepository } from './infra/read/platform-pix-key-payments.read-repository';
import { PlatformPaymentSettingsService } from './application/platform-payment-settings.service';
import { PlatformPaymentSettingsController } from './http/platform-payment-settings.controller';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [PlatformAdminCoreModule, PaymentSettingsModule, BillingCoreModule],
  // Also in self-hosted: the page tells the owner to switch DEPLOYMENT_MODE, and keys can be saved ahead.
  controllers: [PlatformPaymentSettingsController],
  providers: [
    PlatformPaymentSettingsService,
    PlatformPixKeyPaymentsReadRepository,
  ],
})
export class PlatformPaymentSettingsModule {}
