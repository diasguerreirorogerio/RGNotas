import { Module } from '@nestjs/common';
import { IS_SELF_HOSTED } from '@/shared/deployment-mode';
import { PlatformSalesController } from './http/platform-sales.controller';
import { PlatformSalesReadRepository } from './infra/read/platform-sales.read-repository';
import { PlatformAdminCoreModule } from './platform-admin-core.module';

/** Admin → Vendas. Self-hosted has no billing, so no sales to show. */
@Module({
  imports: [PlatformAdminCoreModule],
  controllers: IS_SELF_HOSTED ? [] : [PlatformSalesController],
  providers: [PlatformSalesReadRepository],
})
export class PlatformSalesModule {}
