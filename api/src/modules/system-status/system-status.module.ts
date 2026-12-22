import { type DynamicModule, Module } from '@nestjs/common';
import { EmailExternalModule } from '@/infra/external/email/email-external.module';
import { PlatformAdminCoreModule } from '@/modules/platform-admin/platform-admin-core.module';
import { PortalReachabilityReadModule } from '@/modules/portal-reachability/portal-reachability-read.module';
import { BundledMigrations } from './bundled-migrations';
import type { ProcessRole } from './heartbeat';
import { HeartbeatService, PROCESS_ROLE } from './heartbeat.service';
import { SystemAlertService } from './system-alert.service';
import { PlatformSystemController } from './platform-system.controller';
import { SystemStatusService } from './system-status.service';

/**
 * Heartbeat, Admin → Sistema and the outage alerts. Imported once by the API (with the admin
 * endpoint) and once by the worker; each beats under its own role and watches the other.
 */
@Module({})
export class SystemStatusModule {
  static forRole(role: ProcessRole): DynamicModule {
    return {
      module: SystemStatusModule,
      imports: [
        EmailExternalModule,
        PortalReachabilityReadModule,
        ...(role === 'api' ? [PlatformAdminCoreModule] : []),
      ],
      controllers: role === 'api' ? [PlatformSystemController] : [],
      providers: [
        { provide: PROCESS_ROLE, useValue: role },
        BundledMigrations,
        HeartbeatService,
        SystemStatusService,
        SystemAlertService,
      ],
    };
  }
}
