import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import { PaymentSettingsService } from './application/payment-settings.service';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { StripeSetupService } from './application/stripe-setup.service';
import { WooviSetupService } from './application/woovi-setup.service';
import { EfiSetupService } from './application/efi-setup.service';
import { DeploymentModeWatcher } from './application/deployment-mode-watcher.service';
import { PaymentSettingsRepository } from './domain/payment-settings';
import { PlatformPaymentSettingsOrmEntity } from './infra/platform-payment-settings.orm-entity';
import { SignupOfferController } from './http/signup-offer.controller';
import { TypeOrmPaymentSettingsRepository } from './infra/typeorm-payment-settings.repository';

/** Stripe and Woovi settings edited on Admin → Cobrança, over the .env defaults. */
@Module({
  imports: [TypeOrmModule.forFeature([PlatformPaymentSettingsOrmEntity])],
  controllers: [SignupOfferController],
  providers: [
    SecretsCipherService,
    {
      provide: PaymentSettingsRepository,
      useClass: TypeOrmPaymentSettingsRepository,
    },
    PaymentSettingsService,
    {
      // A factory: the other constructor arguments (exit, boot mode) are for tests.
      provide: DeploymentModeWatcher,
      inject: [PaymentSettingsRepository],
      useFactory: (settings: PaymentSettingsRepository) =>
        new DeploymentModeWatcher(settings),
    },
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
    {
      provide: EfiSetupService,
      inject: [PaymentSettingsService, StripeSetupService],
      useFactory: (
        settings: PaymentSettingsService,
        urls: StripeSetupService,
      ) => new EfiSetupService(settings, urls),
    },
  ],
  exports: [
    PaymentSettingsService,
    StripeSetupService,
    WooviSetupService,
    EfiSetupService,
    DeploymentModeWatcher,
  ],
})
export class PaymentSettingsModule {}
