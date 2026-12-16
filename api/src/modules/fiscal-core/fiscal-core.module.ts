import { Global, Module } from '@nestjs/common';
import { FiscalDocumentRegistry } from './application/fiscal-document.registry';
import { InvoiceTypeRouter } from './application/invoice-type.router';
import { NfeEmissionPreconditions } from './application/nfe-emission-preconditions';
import { NfeLiveRelease } from './domain/ports/nfe-live-release.port';
import { TypeormNfeLiveRelease } from './infra/typeorm-nfe-live-release';
import { TypeormInvoiceSummaries } from './infra/typeorm-invoice-summaries';

@Global()
@Module({
  providers: [
    FiscalDocumentRegistry,
    InvoiceTypeRouter,
    TypeormInvoiceSummaries,
    NfeEmissionPreconditions,
    { provide: NfeLiveRelease, useClass: TypeormNfeLiveRelease },
  ],
  exports: [
    FiscalDocumentRegistry,
    InvoiceTypeRouter,
    NfeEmissionPreconditions,
    NfeLiveRelease,
  ],
})
export class FiscalCoreModule {}
