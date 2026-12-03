import { Module } from '@nestjs/common';
import { EmailModule } from '@/modules/email/email.module';
import { LifecycleEmailsModule } from '@/modules/lifecycle-emails/lifecycle-emails.module';
import { PaymentSettingsModule } from '@/modules/payment-settings/payment-settings.module';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { BillingCoreModule } from './billing-core.module';
import { BillingUsageModule } from './billing-usage.module';
import { RenewalInvoiceService } from './application/renewal-invoice.service';

/**
 * Renewal invoices and Pix receipts with the PDF attached. The receipt listener runs wherever a
 * payment is confirmed (API and worker); the daily notices are scheduled by the worker only.
 */
@Module({
  imports: [
    BillingCoreModule,
    BillingUsageModule,
    EmailModule,
    LifecycleEmailsModule,
    PaymentSettingsModule,
  ],
  providers: [PricingService, RenewalInvoiceService],
  exports: [RenewalInvoiceService],
})
export class RenewalInvoicesModule {}
