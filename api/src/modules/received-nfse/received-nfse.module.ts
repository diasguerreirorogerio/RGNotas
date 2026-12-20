import { Module } from '@nestjs/common';
import { CompanyModule } from '@/modules/company/company.module';
import { ReceivedNfseService } from './application/received-nfse.service';
import { ReceivedNfseRepository } from './domain/received-nfse';
import { ReceivedNfseController } from './http/received-nfse.controller';
import { TypeormReceivedNfseRepository } from './infra/typeorm-received-nfse.repository';

/** NFS-e recebidas: the notes in which the company is the taker or the intermediary. */
@Module({
  imports: [CompanyModule],
  controllers: [ReceivedNfseController],
  providers: [
    ReceivedNfseService,
    {
      provide: ReceivedNfseRepository,
      useClass: TypeormReceivedNfseRepository,
    },
  ],
})
export class ReceivedNfseModule {}
