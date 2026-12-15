import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { RenewalInvoicesModule } from '@/modules/billing/renewal-invoices.module';
import { EmailModule } from '@/modules/email/email.module';
import { IS_SELF_HOSTED } from '@/shared/deployment-mode';
import { PlatformEmailsService } from './application/platform-emails.service';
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
  ],
  // Self-hosted has no billing, so no receipt to resend; the e-mail log stays.
  controllers: IS_SELF_HOSTED
    ? [PlatformEmailsController]
    : [PlatformEmailsController, PlatformTenantPaymentsController],
  providers: [PlatformEmailsService],
})
export class PlatformEmailsModule {}
