import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { PlatformAccountDeletionService } from './application/platform-account-deletion.service';
import { PlatformImpersonationService } from './application/platform-impersonation.service';
import { PlatformUserLifecycleController } from './http/platform-user-lifecycle.controller';
import { PlatformAccountDeletionRepository } from './infra/platform-account-deletion.repository';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [PlatformAdminCoreModule, AuthModule],
  controllers: [PlatformUserLifecycleController],
  providers: [
    PlatformAccountDeletionRepository,
    PlatformAccountDeletionService,
    PlatformImpersonationService,
  ],
})
export class PlatformUserLifecycleModule {}
