import { Controller, Get, Header } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { PublicRoute } from '@/modules/auth/application/public-route.decorator';
import { RawResponse } from '@/shared/http/response.interceptor';
import { PlatformCommunicationService } from './infra/platform-communication.service';
import type { PlatformStatus } from './platform-communication.types';

/** The banner and the maintenance mode, for the dashboard. Public and secret-free. */
@Controller('status')
@PublicRoute()
@ApiTags('status')
export class PlatformStatusController {
  constructor(private readonly communication: PlatformCommunicationService) {}

  @Get()
  @RawResponse()
  @Header('Cache-Control', 'no-store')
  @ApiExcludeEndpoint()
  get(): PlatformStatus {
    return this.communication.status();
  }
}
