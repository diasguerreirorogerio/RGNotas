import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import type { StripeCheckResult } from '@/modules/payment-settings/application/stripe-setup.service';
import type { WooviCheckResult } from '@/modules/payment-settings/application/woovi-setup.service';
import { PlatformPaymentSettingsService } from '../application/platform-payment-settings.service';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import type { PlatformPaymentSettings } from '../platform-admin.contract';
import { PlatformPaymentSettingsDto } from './platform-payment-settings.dto';

/** Admin → Cobrança. Keys go in, never out: the answer only says where a secret comes from. */
@PlatformAdminRoute()
@Controller('platform/payment-settings')
export class PlatformPaymentSettingsController {
  constructor(private readonly settings: PlatformPaymentSettingsService) {}

  @Get()
  async get(): Promise<DataEnvelope<PlatformPaymentSettings>> {
    return data(await this.settings.get());
  }

  @Put()
  async update(
    @Req() req: RequestWithPlatformAdmin,
    @Body() body: PlatformPaymentSettingsDto,
  ): Promise<DataEnvelope<PlatformPaymentSettings>> {
    return data(await this.settings.update(req.platformAdmin!, { ...body }));
  }

  @Post('stripe/check')
  @HttpCode(200)
  async check(): Promise<DataEnvelope<StripeCheckResult>> {
    return data(await this.settings.check());
  }

  @Post('stripe/provision')
  @HttpCode(200)
  async provision(
    @Req() req: RequestWithPlatformAdmin,
  ): Promise<DataEnvelope<StripeCheckResult>> {
    return data(await this.settings.provision(req.platformAdmin!));
  }

  @Post('woovi/check')
  @HttpCode(200)
  async wooviCheck(): Promise<DataEnvelope<WooviCheckResult>> {
    return data(await this.settings.wooviCheck());
  }

  @Post('woovi/provision')
  @HttpCode(200)
  async wooviProvision(
    @Req() req: RequestWithPlatformAdmin,
  ): Promise<DataEnvelope<WooviCheckResult>> {
    return data(await this.settings.wooviProvision(req.platformAdmin!));
  }
}
