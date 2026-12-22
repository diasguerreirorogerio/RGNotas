import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import { CompanyModule } from '@/modules/company/company.module';
import { DownloadLinksModule } from '@/modules/download-links/download-links.module';
import { CustomerPortalService } from './customer-portal.service';
import { CustomerPortalRepository } from './domain/customer-portal';
import { CustomerPortalController } from './http/customer-portal.controller';
import { CustomerPortalPageController } from './http/customer-portal-page.controller';
import { CustomerPortalLinkOrmEntity } from './infra/customer-portal-link.orm-entity';
import { TypeOrmCustomerPortalRepository } from './infra/customer-portal.repository';

/** The page where a customer sees the notes issued to them (`/c/:token`). The API only. */
@Module({
  imports: [
    CompanyModule,
    DownloadLinksModule,
    TypeOrmModule.forFeature([CustomerPortalLinkOrmEntity]),
  ],
  controllers: [CustomerPortalController, CustomerPortalPageController],
  providers: [
    {
      provide: CustomerPortalRepository,
      useClass: TypeOrmCustomerPortalRepository,
    },
    CustomerPortalService,
    SecretsCipherService,
  ],
})
export class CustomerPortalModule {}
