import { Module } from '@nestjs/common';
import { RevenueReportService } from './application/revenue-report.service';
import { IRevenueReportRepository } from './domain/revenue-report';
import { ReportsController } from './http/reports.controller';
import { RevenueReportRepository } from './infra/revenue-report.repository';

/** Dashboard → Relatórios: revenue of the issued notes, read-only. */
@Module({
  controllers: [ReportsController],
  providers: [
    { provide: IRevenueReportRepository, useClass: RevenueReportRepository },
    RevenueReportService,
  ],
})
export class ReportsModule {}
