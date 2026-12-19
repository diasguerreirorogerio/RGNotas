import { Module } from '@nestjs/common';
import { CompanyModule } from '@/modules/company/company.module';
import { FiscalEventsService } from './application/fiscal-events.service';
import { FiscalEventsRepository } from './domain/fiscal-event';
import { FiscalEventsController } from './http/fiscal-events.controller';
import { TypeormFiscalEventsRepository } from './infra/typeorm-fiscal-events.repository';

/** Painel de eventos: the events of the company's notes, issued and received, in one list. */
@Module({
  imports: [CompanyModule],
  controllers: [FiscalEventsController],
  providers: [
    FiscalEventsService,
    {
      provide: FiscalEventsRepository,
      useClass: TypeormFiscalEventsRepository,
    },
  ],
})
export class FiscalEventsModule {}
