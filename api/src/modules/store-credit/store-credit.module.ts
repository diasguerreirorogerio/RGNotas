import { Module } from '@nestjs/common';
import { StoreCreditService } from './application/store-credit.service';
import { StoreCreditRepository } from './domain/store-credit';
import { StoreCreditController } from './http/store-credit.controller';
import { TypeormStoreCreditRepository } from './infra/typeorm-store-credit.repository';

/** Fiado no balcão: credit limits of saved customers and their open store-credit sales. */
@Module({
  controllers: [StoreCreditController],
  providers: [
    StoreCreditService,
    { provide: StoreCreditRepository, useClass: TypeormStoreCreditRepository },
  ],
})
export class StoreCreditModule {}
