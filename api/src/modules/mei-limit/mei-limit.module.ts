import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyModule } from '@/modules/company/company.module';
import { MeiLimitService } from './application/mei-limit.service';
import { MeiReportService } from './application/mei-report.service';
import { MeiReportRepository } from './domain/mei-report';
import { MeiReportController } from './http/mei-report.controller';
import { MeiMonthlyUnbilledOrmEntity } from './infra/mei-monthly-unbilled.orm-entity';
import { TypeOrmMeiReportRepository } from './infra/mei-report.repository';
import { MeiLimitController } from './http/mei-limit.controller';
import { MeiLimitNoticeOrmEntity } from './infra/mei-limit-notice.orm-entity';
import { IMeiLimitRepository } from './domain/mei-limit.repository';
import { MeiLimitRepository } from './infra/mei-limit.repository';
import { MeiManualRevenueOrmEntity } from './infra/mei-manual-revenue.orm-entity';
import { PortalIssuedNoteOrmEntity } from './infra/portal-issued-note.orm-entity';

/**
 * The yearly revenue limit of a MEI (the figures, the manual revenue and the warnings at emission) and
 * the monthly report of gross revenue.
 */
@Module({
  imports: [
    CompanyModule,
    TypeOrmModule.forFeature([
      MeiManualRevenueOrmEntity,
      MeiLimitNoticeOrmEntity,
      PortalIssuedNoteOrmEntity,
      MeiMonthlyUnbilledOrmEntity,
    ]),
  ],
  controllers: [MeiLimitController, MeiReportController],
  providers: [
    { provide: IMeiLimitRepository, useClass: MeiLimitRepository },
    MeiLimitService,
    { provide: MeiReportRepository, useClass: TypeOrmMeiReportRepository },
    MeiReportService,
  ],
  exports: [MeiLimitService, IMeiLimitRepository],
})
export class MeiLimitModule {}
