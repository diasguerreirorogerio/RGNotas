import { Module } from '@nestjs/common';
import { EmailModule } from '@/modules/email/email.module';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import {
  PixAccountService,
  WOOVI_CLIENT_FACTORY,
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
  PixChargeController,
  PixChargeWebhookController,
} from './http/pix-charge.controller';

/** Charging notes by Pix in the company's own Woovi account (and, next, what is still to receive). */
@Module({
  imports: [EmailModule],
  controllers: [
    PixAccountController,
    PixChargeController,
    PixChargeWebhookController,
    ReceivablesController,
  ],
  providers: [
    SecretsCipherService,
    { provide: WOOVI_CLIENT_FACTORY, useValue: defaultWooviClientFactory },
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
  exports: [PixChargeService, ReceivablesRepository],
})
export class ReceivablesModule {}
