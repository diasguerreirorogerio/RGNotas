import { Controller, Get } from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import { PlatformAttentionReadRepository } from '../infra/read/platform-attention.read-repository';
import { PlatformBillingHealthReadRepository } from '../infra/read/platform-billing-health.read-repository';
import type {
  PlatformAttention,
  PlatformBillingHealth,
} from '../platform-admin.contract';
import { PlatformAdminRoute } from '../platform-admin.guard';

@PlatformAdminRoute()
@Controller('platform')
export class PlatformAttentionController {
  constructor(
    private readonly attention: PlatformAttentionReadRepository,
    private readonly billingHealth: PlatformBillingHealthReadRepository,
  ) {}

  @Get('attention')
  async get(): Promise<DataEnvelope<PlatformAttention>> {
    return data(await this.attention.snapshot(new Date()));
  }

  /** Admin → Cobrança: payment notices, stuck Pix charges and plan grants ending soon. */
  @Get('billing-health')
  async health(): Promise<DataEnvelope<PlatformBillingHealth>> {
    return data(await this.billingHealth.snapshot(new Date()));
  }
}
