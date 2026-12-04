import { Module } from '@nestjs/common';
import { EmailModule } from '@/modules/email/email.module';
import { PlatformCommunicationModule } from '@/modules/platform-communication/platform-communication.module';
import { PlatformCommunicationAdminService } from './application/platform-communication-admin.service';
import { PlatformCommunicationController } from './http/platform-communication.controller';
import { PlatformBroadcastRecipientsReadRepository } from './infra/read/platform-broadcast-recipients.read-repository';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [PlatformAdminCoreModule, PlatformCommunicationModule, EmailModule],
  controllers: [PlatformCommunicationController],
  providers: [
    PlatformCommunicationAdminService,
    PlatformBroadcastRecipientsReadRepository,
  ],
})
export class PlatformCommunicationAdminModule {}
