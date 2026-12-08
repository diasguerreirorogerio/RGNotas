import { Module } from '@nestjs/common';
import { RevenueReportService } from './application/revenue-report.service';
import { RevenueWorkbookService } from './application/revenue-workbook.service';
import { IRevenueReportRepository } from './domain/revenue-report';
import { RevenueReportRepository } from './infra/revenue-report.repository';

/** The revenue report without its route: also used by the accountant's monthly package (worker). */
@Module({
  providers: [
    { provide: IRevenueReportRepository, useClass: RevenueReportRepository },
    RevenueReportService,
    RevenueWorkbookService,
  ],
  exports: [RevenueReportService, RevenueWorkbookService],
})
export class ReportsCoreModule {}
