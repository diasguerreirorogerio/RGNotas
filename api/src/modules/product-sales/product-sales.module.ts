import { Module } from '@nestjs/common';
import { CompanyModule } from '@/modules/company/company.module';
import { ProductSalesService } from './application/product-sales.service';
import { ProductSalesRepository } from './domain/product-sales';
import { ProductSalesController } from './http/product-sales.controller';
import { TypeormProductSalesRepository } from './infra/typeorm-product-sales.repository';

/** Produtos → Vendas por produto: read-only, from the authorized NF-e and NFC-e. */
@Module({
  imports: [CompanyModule],
  controllers: [ProductSalesController],
  providers: [
    ProductSalesService,
    {
      provide: ProductSalesRepository,
      useClass: TypeormProductSalesRepository,
    },
  ],
})
export class ProductSalesModule {}
