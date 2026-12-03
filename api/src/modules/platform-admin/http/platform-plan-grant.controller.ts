import {
  Body,
  Controller,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import { PlatformPlanGrantService } from '../application/platform-plan-grant.service';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import type { PlanGrantResult } from '../platform-admin.contract';
import {
  PlatformPlanExtendDto,
  PlatformPlanGrantDto,
  PlatformPlanRevokeDto,
} from './platform-plan-grant.dto';

const tenantIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new NotFoundException({
      code: 'RESOURCE_NOT_FOUND',
      message: 'Resource not found',
    }),
});

/** Plan without a charge (owner, partners). Not registered in self-hosted mode. */
@PlatformAdminRoute()
@Controller('platform/tenants')
export class PlatformPlanGrantController {
  constructor(private readonly grants: PlatformPlanGrantService) {}

  @Post(':tenantId/plan-grant')
  @HttpCode(200)
  async grant(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', tenantIdPipe) tenantId: string,
    @Body() body: PlatformPlanGrantDto,
  ): Promise<DataEnvelope<PlanGrantResult>> {
    return data(
      await this.grants.grant(req.platformAdmin!, tenantId, {
        planSlug: body.planSlug,
        reason: body.reason,
        until: body.until ? new Date(body.until) : null,
      }),
    );
  }

  @Post(':tenantId/plan-grant/revoke')
  @HttpCode(200)
  async revoke(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', tenantIdPipe) tenantId: string,
    @Body() body: PlatformPlanRevokeDto,
  ): Promise<DataEnvelope<PlanGrantResult>> {
    return data(
      await this.grants.revoke(req.platformAdmin!, tenantId, {
        reason: body.reason,
      }),
    );
  }

  @Post(':tenantId/plan-grant/extend')
  @HttpCode(200)
  async extend(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', tenantIdPipe) tenantId: string,
    @Body() body: PlatformPlanExtendDto,
  ): Promise<DataEnvelope<PlanGrantResult>> {
    return data(
      await this.grants.extend(req.platformAdmin!, tenantId, {
        reason: body.reason,
        days: body.days,
      }),
    );
  }
}
