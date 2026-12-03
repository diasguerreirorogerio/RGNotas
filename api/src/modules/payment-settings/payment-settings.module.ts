import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import { PaymentSettingsService } from './application/payment-settings.service';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { StripeSetupService } from './application/stripe-setup.service';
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
  ],
  exports: [PaymentSettingsService, StripeSetupService],
})
export class PaymentSettingsModule {}
