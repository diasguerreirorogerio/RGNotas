import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyModule } from '@/modules/company/company.module';
import { LoyaltyService } from './application/loyalty.service';
import { LoyaltyRepository } from './domain/loyalty';
import { LoyaltyController } from './http/loyalty.controller';
import { LoyaltyEntryOrmEntity } from './infra/loyalty-entry.orm-entity';
import { LoyaltyProgramOrmEntity } from './infra/loyalty-program.orm-entity';
import { TypeormLoyaltyRepository } from './infra/typeorm-loyalty.repository';

/** Cashback de fidelidade at the counter. */
@Module({
  imports: [
    CompanyModule,
    TypeOrmModule.forFeature([LoyaltyProgramOrmEntity, LoyaltyEntryOrmEntity]),
  ],
  controllers: [LoyaltyController],
  providers: [
    LoyaltyService,
    { provide: LoyaltyRepository, useClass: TypeormLoyaltyRepository },
  ],
})
export class LoyaltyModule {}
