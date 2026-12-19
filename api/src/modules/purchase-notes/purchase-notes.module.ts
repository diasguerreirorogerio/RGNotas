import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyModule } from '@/modules/company/company.module';
import { NfeModule } from '@/modules/nfe/nfe.module';
import { PortalReachabilityReadModule } from '@/modules/portal-reachability/portal-reachability-read.module';
import { ServiceFavoritesModule } from '@/modules/service-favorites/service-favorites.module';
import { PurchaseNotesService } from './application/purchase-notes.service';
import { PurchaseNotesZipService } from './application/purchase-notes-zip.service';
import { PurchaseNotesRepository } from './domain/purchase-note';
import { PurchaseNotesGateway } from './domain/purchase-notes.gateway';
import { PurchaseNotesController } from './http/purchase-notes.controller';
import { PurchaseNoteOrmEntity } from './infra/purchase-note.orm-entity';
import { PurchaseNoteEventOrmEntity } from './infra/purchase-note-event.orm-entity';
import { PurchaseNoteSyncStateOrmEntity } from './infra/purchase-note-sync-state.orm-entity';
import { SefazPurchaseNotesGateway } from './infra/sefaz-purchase-notes.gateway';
import { TypeormPurchaseNotesRepository } from './infra/typeorm-purchase-notes.repository';
import { PurchaseNotesSyncScheduler } from './jobs/purchase-notes-sync.scheduler';
import { PurchaseNotesXmlQueueScheduler } from './jobs/purchase-notes-xml-queue.scheduler';

/**
 * Notas de compra: the NF-e issued to the company's CNPJ, read from the SEFAZ (Ambiente Nacional)
 * and, on the person's click, turned into products through the purchase XML import.
 */
@Module({
  imports: [
    CompanyModule,
    NfeModule,
    ServiceFavoritesModule,
    PortalReachabilityReadModule,
    TypeOrmModule.forFeature([
      PurchaseNoteOrmEntity,
      PurchaseNoteSyncStateOrmEntity,
      PurchaseNoteEventOrmEntity,
    ]),
  ],
  controllers: [PurchaseNotesController],
  providers: [
    PurchaseNotesService,
    PurchaseNotesZipService,
    PurchaseNotesSyncScheduler,
    PurchaseNotesXmlQueueScheduler,
    {
      provide: PurchaseNotesRepository,
      useClass: TypeormPurchaseNotesRepository,
    },
    { provide: PurchaseNotesGateway, useClass: SefazPurchaseNotesGateway },
  ],
})
export class PurchaseNotesModule {}
