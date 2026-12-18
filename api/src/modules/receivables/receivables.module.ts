import { Module } from '@nestjs/common';
import { EmailModule } from '@/modules/email/email.module';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import {
  EFI_ACCOUNT_CLIENT_FACTORY,
  EFI_BILLET_CLIENT_FACTORY,
  PixAccountService,
  WOOVI_CLIENT_FACTORY,
  defaultEfiBilletClientFactory,
  defaultEfiClientFactory,
  defaultWooviClientFactory,
} from './application/pix-account.service';
import { PixChargeService } from './application/pix-charge.service';
import { ReceivablesService } from './application/receivables.service';
import { ReceivableRemindersService } from './application/receivable-reminders.service';
import { ReceivableRemindersScheduler } from './jobs/receivable-reminders.scheduler';
import { ReceivablesController } from './http/receivables.controller';
import {
  BillableDocumentReader,
  ReceivablesRepository,
} from './domain/receivable';
import { TypeormBillableDocumentReader } from './infra/typeorm-billable-document.reader';
import { TypeormReceivablesRepository } from './infra/typeorm-receivables.repository';
import { PixAccountController } from './http/pix-account.controller';
import {
  EfiBilletWebhookController,
  EfiPixChargeWebhookController,
  PixChargeController,
  PixChargeWebhookController,
} from './http/pix-charge.controller';

/** Charging notes by Pix in the company's own Woovi or Efí account, and what is still to receive. */
@Module({
  imports: [EmailModule],
  controllers: [
    PixAccountController,
    PixChargeController,
    PixChargeWebhookController,
    EfiPixChargeWebhookController,
    EfiBilletWebhookController,
    ReceivablesController,
  ],
  providers: [
    SecretsCipherService,
    { provide: WOOVI_CLIENT_FACTORY, useValue: defaultWooviClientFactory },
    { provide: EFI_ACCOUNT_CLIENT_FACTORY, useValue: defaultEfiClientFactory },
    {
      provide: EFI_BILLET_CLIENT_FACTORY,
      useValue: defaultEfiBilletClientFactory,
    },
    PixAccountService,
    PixChargeService,
    ReceivablesService,
    ReceivableRemindersService,
    ReceivableRemindersScheduler,
    { provide: ReceivablesRepository, useClass: TypeormReceivablesRepository },
    {
      provide: BillableDocumentReader,
      useClass: TypeormBillableDocumentReader,
    },
  ],
  exports: [
    PixChargeService,
    ReceivablesService,
    ReceivablesRepository,
    BillableDocumentReader,
  ],
})
export class ReceivablesModule {}
