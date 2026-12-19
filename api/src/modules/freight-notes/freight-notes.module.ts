import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyModule } from '@/modules/company/company.module';
import { NfeModule } from '@/modules/nfe/nfe.module';
import { PortalReachabilityReadModule } from '@/modules/portal-reachability/portal-reachability-read.module';
import { FreightNotesService } from './application/freight-notes.service';
import {
  FreightNotesGateway,
  FreightNotesRepository,
} from './domain/freight-note';
import { FreightNotesController } from './http/freight-notes.controller';
import {
  FreightNoteEventOrmEntity,
  FreightNoteOrmEntity,
  FreightNoteSyncStateOrmEntity,
} from './infra/freight-note.orm-entity';
import { SefazFreightNotesGateway } from './infra/sefaz-freight-notes.gateway';
import { TypeormFreightNotesRepository } from './infra/typeorm-freight-notes.repository';
import { FreightNotesSyncScheduler } from './jobs/freight-notes-sync.scheduler';

/** CT-e de frete: the CT-e the Ambiente Nacional distributes to the company, with events and XML. */
@Module({
  imports: [
    CompanyModule,
    NfeModule,
    PortalReachabilityReadModule,
    TypeOrmModule.forFeature([
      FreightNoteOrmEntity,
      FreightNoteEventOrmEntity,
      FreightNoteSyncStateOrmEntity,
    ]),
  ],
  controllers: [FreightNotesController],
  providers: [
    FreightNotesService,
    FreightNotesSyncScheduler,
    {
      provide: FreightNotesRepository,
      useClass: TypeormFreightNotesRepository,
    },
    { provide: FreightNotesGateway, useClass: SefazFreightNotesGateway },
  ],
})
export class FreightNotesModule {}
