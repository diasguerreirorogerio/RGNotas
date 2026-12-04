import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PlatformCommunicationOrmEntity } from './infra/platform-communication.orm-entity';
import { PlatformCommunicationService } from './infra/platform-communication.service';
import { PlatformStatusController } from './platform-status.controller';

/** Banner and maintenance mode. The MaintenanceGuard is registered by AuthModule, after the auth guards. */
@Module({
  imports: [TypeOrmModule.forFeature([PlatformCommunicationOrmEntity])],
  controllers: [PlatformStatusController],
  providers: [PlatformCommunicationService],
  exports: [PlatformCommunicationService],
})
export class PlatformCommunicationModule {}
