import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyModule } from '@/modules/company/company.module';
import { SalespeopleService } from './application/salespeople.service';
import { SalespeopleRepository } from './domain/salesperson';
import { SalespeopleController } from './http/salespeople.controller';
import { SalespersonSaleOrmEntity } from './infra/salesperson-sale.orm-entity';
import { SalespersonOrmEntity } from './infra/salesperson.orm-entity';
import { TypeormSalespeopleRepository } from './infra/typeorm-salespeople.repository';

/** Vendedor e comissão at the counter. */
@Module({
  imports: [
    CompanyModule,
    TypeOrmModule.forFeature([SalespersonOrmEntity, SalespersonSaleOrmEntity]),
  ],
  controllers: [SalespeopleController],
  providers: [
    SalespeopleService,
    { provide: SalespeopleRepository, useClass: TypeormSalespeopleRepository },
  ],
  exports: [SalespeopleService, SalespeopleRepository],
})
export class SalespeopleModule {}
