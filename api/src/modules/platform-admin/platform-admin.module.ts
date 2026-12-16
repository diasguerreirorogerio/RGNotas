import { Module } from '@nestjs/common';
import { PlatformAccountModule } from './platform-account.module';
import { PlatformCommunicationAdminModule } from './platform-communication-admin.module';
import { PlatformAttentionModule } from './platform-attention.module';
import { PlatformAuditModule } from './platform-audit.module';
import { PlatformContingencyModule } from './platform-contingency.module';
import { PlatformCouponsModule } from './platform-coupons.module';
import { PlatformCreditGrantModule } from './platform-credit-grant.module';
import { PlatformNonpaymentModule } from './platform-nonpayment.module';
import { PlatformPaymentSettingsModule } from './platform-payment-settings.module';
import { PlatformPlanGrantModule } from './platform-plan-grant.module';
import { PlatformPlansModule } from './platform-plans.module';
import { PlatformOverviewModule } from './platform-overview.module';
import { PlatformUserDetailModule } from './platform-user-detail.module';
import { PlatformUserLifecycleModule } from './platform-user-lifecycle.module';
import { PlatformUsersModule } from './platform-users.module';

/** Platform owner area (`/v1/platform/*`). API only: the worker never loads it. */
import { PlatformEmailsModule } from './platform-emails.module';
import { PlatformSalesModule } from './platform-sales.module';

@Module({
  imports: [
    PlatformOverviewModule,
    PlatformUsersModule,
    PlatformUserDetailModule,
    PlatformAccountModule,
    PlatformUserLifecycleModule,
    PlatformCommunicationAdminModule,
    PlatformAttentionModule,
    PlatformAuditModule,
    PlatformCreditGrantModule,
    PlatformPlanGrantModule,
    PlatformPlansModule,
    PlatformCouponsModule,
    PlatformPaymentSettingsModule,
    PlatformNonpaymentModule,
    PlatformContingencyModule,
    PlatformEmailsModule,
    PlatformSalesModule,
  ],
})
export class PlatformAdminModule {}
