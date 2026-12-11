import { Module } from '@nestjs/common';
import { EmailModule } from '@/modules/email/email.module';
import { LifecycleEmailsModule } from '@/modules/lifecycle-emails/lifecycle-emails.module';
import { PaymentSettingsModule } from '@/modules/payment-settings/payment-settings.module';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { BillingCoreModule } from './billing-core.module';
import { BillingUsageModule } from './billing-usage.module';
import { RenewalInvoiceService } from './application/renewal-invoice.service';
import { NonpaymentService } from './application/nonpayment.service';
import { SaleNoticeService } from './application/sale-notice.service';
import { TenantSuspensionModule } from '@/modules/auth/tenant-suspension.module';

/**
 * Renewal invoices and Pix receipts with the PDF attached. The receipt listener runs wherever a
 * payment is confirmed (API and worker); the daily notices are scheduled by the worker only.
 * The admins' sale notice runs where the payment is confirmed too.
 * The same for unpaid plans: reactivation after a payment runs anywhere, the daily pass in the worker.
 */
@Module({
  imports: [
    BillingCoreModule,
    BillingUsageModule,
    EmailModule,
    LifecycleEmailsModule,
    PaymentSettingsModule,
    TenantSuspensionModule,
  ],
  providers: [
    PricingService,
    RenewalInvoiceService,
    NonpaymentService,
    SaleNoticeService,
  ],
  exports: [RenewalInvoiceService, NonpaymentService, TenantSuspensionModule],
})
export class RenewalInvoicesModule {}
