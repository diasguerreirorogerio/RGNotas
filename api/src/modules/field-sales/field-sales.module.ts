import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { CompanyModule } from '@/modules/company/company.module';
import { PriceRulesModule } from '@/modules/price-rules/price-rules.module';
import { ProductOrdersModule } from '@/modules/product-orders/product-orders.module';
import { SalespeopleModule } from '@/modules/salespeople/salespeople.module';
import { FieldSalesService } from './application/field-sales.service';
import { FieldSalesRepository } from './domain/field-sales';
import { FieldSalesController } from './http/field-sales.controller';
import { SalesTeamController } from './http/sales-team.controller';
import { TypeormFieldSalesRepository } from './infra/typeorm-field-sales.repository';

/** Força de venda: the API of the sales app (RG Vendas) and the team page of the panel. */
@Module({
  imports: [
    AuthModule,
    CompanyModule,
    PriceRulesModule,
    ProductOrdersModule,
    SalespeopleModule,
  ],
  controllers: [FieldSalesController, SalesTeamController],
  providers: [
    FieldSalesService,
    { provide: FieldSalesRepository, useClass: TypeormFieldSalesRepository },
  ],
})
export class FieldSalesModule {}
