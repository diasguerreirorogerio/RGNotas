import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { PlatformAccountService } from './application/platform-account.service';
import { PlatformAccountController } from './http/platform-account.controller';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

@Module({
  imports: [PlatformAdminCoreModule, AuthModule],
  controllers: [PlatformAccountController],
  providers: [PlatformAccountService],
})
export class PlatformAccountModule {}
