import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import { PaymentSettingsService } from './application/payment-settings.service';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { StripeSetupService } from './application/stripe-setup.service';
import { WooviSetupService } from './application/woovi-setup.service';
import { PaymentSettingsRepository } from './domain/payment-settings';
import { PlatformPaymentSettingsOrmEntity } from './infra/platform-payment-settings.orm-entity';
import { TypeOrmPaymentSettingsRepository } from './infra/typeorm-payment-settings.repository';

/** Stripe and Woovi settings edited on Admin → Cobrança, over the .env defaults. */
@Module({
  imports: [TypeOrmModule.forFeature([PlatformPaymentSettingsOrmEntity])],
  providers: [
    SecretsCipherService,
    {
      provide: PaymentSettingsRepository,
      useClass: TypeOrmPaymentSettingsRepository,
    },
    PaymentSettingsService,
    PricingService,
    StripeSetupService,
    {
      // A factory: the third constructor argument (the client builder) is for tests.
      provide: WooviSetupService,
      inject: [PaymentSettingsService, StripeSetupService],
      useFactory: (
        settings: PaymentSettingsService,
        urls: StripeSetupService,
      ) => new WooviSetupService(settings, urls),
    },
  ],
  exports: [PaymentSettingsService, StripeSetupService, WooviSetupService],
})
export class PaymentSettingsModule {}
