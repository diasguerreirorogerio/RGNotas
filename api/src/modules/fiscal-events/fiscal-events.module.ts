import { Module } from '@nestjs/common';
import { CertificateModule } from '@/modules/certificate/certificate.module';
import { CompanyModule } from '@/modules/company/company.module';
import { FiscalEventsService } from './application/fiscal-events.service';
import { FiscalEventsRepository } from './domain/fiscal-event';
import { FiscalEventsController } from './http/fiscal-events.controller';
import { TypeormFiscalEventsRepository } from './infra/typeorm-fiscal-events.repository';
import { FiscalEventsDigestScheduler } from './jobs/fiscal-events-digest.scheduler';

/**
 * Painel de eventos: the events of the company's notes, issued and received, in one list, and the
 * daily summary by e-mail (the scheduler runs only in the worker, where the schedule module is).
 */
@Module({
  imports: [CompanyModule, CertificateModule],
  controllers: [FiscalEventsController],
  providers: [
    FiscalEventsService,
    FiscalEventsDigestScheduler,
    {
      provide: FiscalEventsRepository,
      useClass: TypeormFiscalEventsRepository,
    },
  ],
})
export class FiscalEventsModule {}
