import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { RenewalInvoicesModule } from '@/modules/billing/renewal-invoices.module';
import { PaymentSettingsModule } from '@/modules/payment-settings/payment-settings.module';
import { IS_SELF_HOSTED } from '@/shared/deployment-mode';
import { PlatformNonpaymentService } from './application/platform-nonpayment.service';
import { PlatformNonpaymentController } from './http/platform-nonpayment.controller';
import { PlatformNonpaymentReadRepository } from './infra/read/platform-nonpayment.read-repository';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [
    PlatformAdminCoreModule,
    AuthModule,
    PaymentSettingsModule,
    RenewalInvoicesModule,
  ],
  // Self-hosted has no billing: nobody owes a plan (404).
  controllers: IS_SELF_HOSTED ? [] : [PlatformNonpaymentController],
  providers: [PlatformNonpaymentService, PlatformNonpaymentReadRepository],
})
export class PlatformNonpaymentModule {}
