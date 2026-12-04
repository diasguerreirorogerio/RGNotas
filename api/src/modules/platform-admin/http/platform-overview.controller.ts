import { Controller, Get } from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import { PlatformAdminRoute } from '../platform-admin.guard';
import type {
  PlatformBusinessMetrics,
  PlatformOverview,
} from '../platform-admin.contract';
import { PlatformBusinessReadRepository } from '../infra/read/platform-business.read-repository';
import { PlatformOverviewReadRepository } from '../infra/read/platform-overview.read-repository';

@PlatformAdminRoute()
@Controller('platform/overview')
export class PlatformOverviewController {
  constructor(
    private readonly repository: PlatformOverviewReadRepository,
    private readonly business: PlatformBusinessReadRepository,
  ) {}

  @Get()
  async overview(): Promise<DataEnvelope<PlatformOverview>> {
    return data(await this.repository.snapshot(new Date()));
  }

  /** MRR, paying accounts, cancellations, the onboarding funnel, coupons and 12 months. */
  @Get('business')
  async businessMetrics(): Promise<DataEnvelope<PlatformBusinessMetrics>> {
    return data(await this.business.snapshot(new Date()));
  }
}
