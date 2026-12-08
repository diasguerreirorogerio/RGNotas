import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import { PlatformNonpaymentService } from '../application/platform-nonpayment.service';
import type {
  PlatformNonpayment,
  PlatformNonpaymentHoldResult,
  PlatformNonpaymentResendResult,
} from '../platform-admin.contract';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import {
  PlatformNonpaymentHoldDto,
  PlatformNonpaymentResendDto,
} from './platform-nonpayment.dto';

const tenantIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new NotFoundException({
      code: 'RESOURCE_NOT_FOUND',
      message: 'Resource not found',
    }),
});

/** Admin → Inadimplência. Not registered in self-hosted mode (no billing). */
@PlatformAdminRoute()
@Controller('platform')
export class PlatformNonpaymentController {
  constructor(private readonly nonpayment: PlatformNonpaymentService) {}

  @Get('nonpayment')
  async list(): Promise<DataEnvelope<PlatformNonpayment>> {
    return data(await this.nonpayment.list());
  }

  @Post('tenants/:tenantId/nonpayment/hold')
  @HttpCode(200)
  async hold(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', tenantIdPipe) tenantId: string,
    @Body() body: PlatformNonpaymentHoldDto,
  ): Promise<DataEnvelope<PlatformNonpaymentHoldResult>> {
    return data(
      await this.nonpayment.hold(req.platformAdmin!, tenantId, {
        days: body.days,
        reason: body.reason,
      }),
    );
  }

  @Post('tenants/:tenantId/nonpayment/resend')
  @HttpCode(200)
  async resend(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', tenantIdPipe) tenantId: string,
    @Body() body: PlatformNonpaymentResendDto,
  ): Promise<DataEnvelope<PlatformNonpaymentResendResult>> {
    return data(
      await this.nonpayment.resend(req.platformAdmin!, tenantId, {
        reason: body.reason,
      }),
    );
  }
}
