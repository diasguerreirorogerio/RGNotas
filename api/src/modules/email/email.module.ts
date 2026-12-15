// EmailModule only produces jobs (and notes them in the e-mail log). EmailProcessor belongs to WorkerAppModule.
import { Module } from '@nestjs/common';
import { EmailService } from './application/email.service';
import { EmailLogStore } from './infra/email-log.store';
import { WebhooksConfigModule } from '@/modules/webhooks-config/webhooks-config.module';

@Module({
  imports: [WebhooksConfigModule],
  providers: [EmailService, EmailLogStore],
  exports: [EmailService, EmailLogStore],
})
export class EmailModule {}
