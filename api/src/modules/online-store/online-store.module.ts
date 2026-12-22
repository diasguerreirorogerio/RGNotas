import { Module } from '@nestjs/common';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import { OnlineStoreService } from './application/online-store.service';
import {
  OnlineStoreClient,
  OnlineStoreRepository,
} from './domain/online-order';
import {
  OnlineStoreController,
  OnlineStoreInboundController,
} from './http/online-store.controller';
import { NuvemshopClient } from './infra/nuvemshop.client';
import { TypeormOnlineStoreRepository } from './infra/typeorm-online-store.repository';

/** Loja virtual: Nuvemshop orders that become an NF-e. */
@Module({
  controllers: [OnlineStoreController, OnlineStoreInboundController],
  providers: [
    OnlineStoreService,
    SecretsCipherService,
    { provide: OnlineStoreRepository, useClass: TypeormOnlineStoreRepository },
    { provide: OnlineStoreClient, useClass: NuvemshopClient },
  ],
})
export class OnlineStoreModule {}
