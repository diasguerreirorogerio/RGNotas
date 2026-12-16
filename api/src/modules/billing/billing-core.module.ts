import { PlanCatalogModule } from '@/modules/plans/plan-catalog.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CreditsModule } from '@/modules/credits/credits.module';
import { WooviClient } from '@/infra/external/woovi/woovi.client';
import type { WooviConfig } from '@/infra/config/configuration.types';
import { PaymentFulfillmentService } from './application/payment-fulfillment.service';
import { CheckoutRouterService } from './application/checkout-router.service';
import { PaymentReversalService } from './application/payment-reversal.service';
import { PixRefundService } from './application/pix-refund.service';
import { PaymentOpsAlert } from './domain/payment-ops-alert';
import { EmailPaymentOpsAlert } from './infra/email-payment-ops-alert';
import { EmailModule } from '@/modules/email/email.module';
import { PaymentHistoryService } from './application/payment-history.service';
import { StripePaymentsService } from './application/stripe-payments.service';
import { WooviPaymentsService } from './application/woovi-payments.service';
import { PixKeyPaymentsService } from './application/pix-key-payments.service';
import { EfiPaymentsService } from './application/efi-payments.service';
import { EfiClientProvider } from './application/efi-client.provider';
import { PaymentIntentStore } from './domain/payment-intent';
import { PaymentIntentOrmEntity } from './infra/payment-intent.orm-entity';
import { TypeOrmPaymentIntentStore } from './infra/typeorm-payment-intent.store';
import { WOOVI_CONFIG } from './http/woovi-webhook.controller';
import { BillingUsageModule } from './billing-usage.module';
import { BillingService } from './application/billing.service';
import { BillingProvider } from './domain/billing-provider.port';
import { StripeGateway } from '@/infra/external/stripe/stripe.gateway';
import { StripeBillingAdapter } from '@/infra/external/stripe/stripe-billing.adapter';
import { PaymentSettingsModule } from '@/modules/payment-settings/payment-settings.module';
import { PaymentSettingsService } from '@/modules/payment-settings/application/payment-settings.service';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { CouponsModule } from '@/modules/coupons/coupons.module';

@Module({
  imports: [
    BillingUsageModule,
    PlanCatalogModule,
    CreditsModule,
    EmailModule,
    PaymentSettingsModule,
    CouponsModule,
    TypeOrmModule.forFeature([PaymentIntentOrmEntity]),
  ],
  providers: [
    PricingService,
    StripeGateway,
    StripeBillingAdapter,
    { provide: BillingProvider, useExisting: StripeBillingAdapter },
    BillingService,
    {
      // Live view: Admin → Cobrança changes reach the client and the webhook without a restart.
      provide: WOOVI_CONFIG,
      inject: [PaymentSettingsService],
      useFactory: (settings: PaymentSettingsService): WooviConfig =>
        settings.woovi,
    },
    {
      provide: WooviClient,
      inject: [WOOVI_CONFIG],
      useFactory: (config: WooviConfig) => new WooviClient(config),
    },
    { provide: PaymentIntentStore, useClass: TypeOrmPaymentIntentStore },
    { provide: PaymentOpsAlert, useClass: EmailPaymentOpsAlert },
    PaymentReversalService,
    PaymentFulfillmentService,
    StripePaymentsService,
    WooviPaymentsService,
    PixKeyPaymentsService,
    EfiClientProvider,
    EfiPaymentsService,
    CheckoutRouterService,
    PaymentHistoryService,
    PixRefundService,
  ],
  exports: [
    BillingService,
    WooviPaymentsService,
    StripePaymentsService,
    PixKeyPaymentsService,
    EfiClientProvider,
    EfiPaymentsService,
    CheckoutRouterService,
    PaymentHistoryService,
    PixRefundService,
    PaymentOpsAlert,
    PaymentIntentStore,
    WOOVI_CONFIG,
  ],
})
export class BillingCoreModule {}
