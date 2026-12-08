import { Module } from '@nestjs/common';
import { ReportsController } from './http/reports.controller';
import { ReportsCoreModule } from './reports-core.module';

/** Dashboard → Relatórios: revenue of the issued notes, read-only. */
@Module({
  imports: [ReportsCoreModule],
  controllers: [ReportsController],
})
export class ReportsModule {}
