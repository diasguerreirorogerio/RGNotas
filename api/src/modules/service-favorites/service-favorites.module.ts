import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyModule } from '@/modules/company/company.module';
import { ProductImportService } from './application/product-import.service';
import { ProductStructureService } from './application/product-structure.service';
import { ServiceFavoritesService } from './application/service-favorites.service';
import { ProductStructureRepository } from './domain/product-structure';
import { IServiceFavoriteRepository } from './domain/service-favorite';
import { ProductStructureController } from './http/product-structure.controller';
import { ServiceFavoritesController } from './http/service-favorites.controller';
import { ServiceFavoriteOrmEntity } from './infra/service-favorite.orm-entity';
import { TypeOrmProductStructureRepository } from './infra/typeorm-product-structure.repository';
import { TypeOrmServiceFavoriteRepository } from './infra/typeorm-service-favorite.repository';

@Module({
  imports: [
    CompanyModule,
    TypeOrmModule.forFeature([ServiceFavoriteOrmEntity]),
  ],
  controllers: [ServiceFavoritesController, ProductStructureController],
  providers: [
    ServiceFavoritesService,
    ProductImportService,
    ProductStructureService,
    {
      provide: ProductStructureRepository,
      useClass: TypeOrmProductStructureRepository,
    },
    {
      provide: IServiceFavoriteRepository,
      useClass: TypeOrmServiceFavoriteRepository,
    },
  ],
  exports: [ServiceFavoritesService, ProductImportService],
})
export class ServiceFavoritesModule {}
