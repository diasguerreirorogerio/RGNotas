import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PlanOrmEntity } from './infra/plan.orm-entity';
import { PlanCatalogService } from './application/plan-catalog.service';
import { PlanCatalogRepository } from './domain/plan-catalog.repository';
import { TypeOrmPlanCatalogRepository } from './infra/typeorm-plan-catalog.repository';

/** The plan catalog of this process (API and worker), refreshed from the database. */
@Module({
  imports: [TypeOrmModule.forFeature([PlanOrmEntity])],
  providers: [
    PlanCatalogService,
    { provide: PlanCatalogRepository, useClass: TypeOrmPlanCatalogRepository },
  ],
  exports: [PlanCatalogService, PlanCatalogRepository],
})
export class PlanCatalogModule {}
