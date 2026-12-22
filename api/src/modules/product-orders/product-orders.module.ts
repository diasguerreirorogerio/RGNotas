import { Module } from '@nestjs/common';
import { ProductOrdersService } from './application/product-orders.service';
import { ProductOrdersRepository } from './domain/product-order';
import { ProductOrdersController } from './http/product-orders.controller';
import { TypeormProductOrdersRepository } from './infra/typeorm-product-orders.repository';

/** Pedidos de produtos that become an NF-e or a NFC-e. */
@Module({
  controllers: [ProductOrdersController],
  providers: [
    ProductOrdersService,
    {
      provide: ProductOrdersRepository,
      useClass: TypeormProductOrdersRepository,
    },
  ],
  exports: [ProductOrdersService, ProductOrdersRepository],
})
export class ProductOrdersModule {}
