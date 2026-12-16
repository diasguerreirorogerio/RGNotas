import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { RenewalInvoicesModule } from '@/modules/billing/renewal-invoices.module';
import { EmailModule } from '@/modules/email/email.module';
import { IS_SELF_HOSTED } from '@/shared/deployment-mode';
import { PlatformEmailsService } from './application/platform-emails.service';
import { PlatformPaymentRefundService } from './application/platform-payment-refund.service';
import { BillingCoreModule } from '@/modules/billing/billing-core.module';
import {
  PlatformEmailsController,
  PlatformTenantPaymentsController,
} from './http/platform-emails.controller';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [
    PlatformAdminCoreModule,
    AuthModule,
    EmailModule,
    RenewalInvoicesModule,
    BillingCoreModule,
  ],
  // Self-hosted has no billing, so no receipt to resend nor payment to refund; the e-mail log stays.
  controllers: IS_SELF_HOSTED
    ? [PlatformEmailsController]
    : [PlatformEmailsController, PlatformTenantPaymentsController],
  providers: [PlatformEmailsService, PlatformPaymentRefundService],
})
export class PlatformEmailsModule {}
