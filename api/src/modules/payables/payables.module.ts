import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyModule } from '@/modules/company/company.module';
import { PayablesService } from './application/payables.service';
import { PayablesRepository } from './domain/payable';
import { PayablesController } from './http/payables.controller';
import { PayableOrmEntity } from './infra/payable.orm-entity';
import { TypeormPayablesRepository } from './infra/typeorm-payables.repository';

/** Contas a pagar: the installments of the purchase notes and the bills typed by hand. */
@Module({
  imports: [CompanyModule, TypeOrmModule.forFeature([PayableOrmEntity])],
  controllers: [PayablesController],
  providers: [
    PayablesService,
    { provide: PayablesRepository, useClass: TypeormPayablesRepository },
  ],
})
export class PayablesModule {}
