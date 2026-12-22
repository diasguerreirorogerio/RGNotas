import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyModule } from '@/modules/company/company.module';
import { PriceRulesService } from './application/price-rules.service';
import { PriceRulesRepository } from './domain/price-rule';
import { PriceRulesController } from './http/price-rules.controller';
import { ProductPriceRuleOrmEntity } from './infra/product-price-rule.orm-entity';
import { TypeormPriceRulesRepository } from './infra/typeorm-price-rules.repository';

/** Preço de atacado e promoção of the products, applied at the counter. */
@Module({
  imports: [
    CompanyModule,
    TypeOrmModule.forFeature([ProductPriceRuleOrmEntity]),
  ],
  controllers: [PriceRulesController],
  providers: [
    PriceRulesService,
    { provide: PriceRulesRepository, useClass: TypeormPriceRulesRepository },
  ],
  exports: [PriceRulesRepository],
})
export class PriceRulesModule {}
