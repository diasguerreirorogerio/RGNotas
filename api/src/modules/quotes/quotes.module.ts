import { Module } from '@nestjs/common';
import { QuotesService } from './application/quotes.service';
import { QuotesRepository } from './domain/quote';
import { QuotesController } from './http/quotes.controller';
import { TypeormQuotesRepository } from './infra/typeorm-quotes.repository';

/** Orçamentos that become an NFS-e. */
@Module({
  controllers: [QuotesController],
  providers: [
    QuotesService,
    { provide: QuotesRepository, useClass: TypeormQuotesRepository },
  ],
})
export class QuotesModule {}
