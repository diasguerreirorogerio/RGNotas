import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantOrmEntity } from '@/infra/persistence/typeorm/entities/tenant.orm-entity';
import { TenantSuspensionService } from './infra/tenant-suspension.service';

/**
 * The suspended accounts, on their own so the billing jobs (API and worker) use them without the
 * whole AuthModule. AuthModule re-exports it: one list per process.
 */
@Module({
  imports: [TypeOrmModule.forFeature([TenantOrmEntity])],
  providers: [TenantSuspensionService],
  exports: [TenantSuspensionService],
})
export class TenantSuspensionModule {}
