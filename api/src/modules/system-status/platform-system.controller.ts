import { Controller, Get } from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import { PlatformAdminRoute } from '@/modules/platform-admin/platform-admin.guard';
import type { SystemStatus } from './system-status';
import { SystemStatusService } from './system-status.service';

@PlatformAdminRoute()
@Controller('platform')
export class PlatformSystemController {
  constructor(private readonly status: SystemStatusService) {}

  /** Admin → Sistema: versions, migrations, queue, calculator and portals. */
  @Get('system')
  async get(): Promise<DataEnvelope<SystemStatus>> {
    return data(await this.status.snapshot());
  }
}
