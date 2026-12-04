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
import type { PlatformCommunicationSettings } from '@/modules/platform-communication/platform-communication.types';
import {
  PlatformCommunicationAdminService,
  type BroadcastPreview,
} from '../application/platform-communication-admin.service';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import {
  PlatformBroadcastDto,
  PlatformBroadcastPreviewDto,
  PlatformCommunicationDto,
} from './platform-communication.dto';

/** Admin → Comunicação: dashboard banner, maintenance mode and e-mail to a group. */
@PlatformAdminRoute()
@Controller('platform/communication')
export class PlatformCommunicationController {
  constructor(private readonly service: PlatformCommunicationAdminService) {}

  @Get()
  get(): DataEnvelope<PlatformCommunicationSettings> {
    return data(this.service.settings());
  }

  @Put()
  async save(
    @Req() req: RequestWithPlatformAdmin,
    @Body() body: PlatformCommunicationDto,
  ): Promise<DataEnvelope<PlatformCommunicationSettings>> {
    return data(
      await this.service.save(req.platformAdmin!, {
        ...(body.banner
          ? {
              banner: {
                message: body.banner.message ?? null,
                level: body.banner.level,
                until: body.banner.until ?? null,
              },
            }
          : {}),
        ...(body.maintenance
          ? {
              maintenance: {
                enabled: body.maintenance.enabled,
                message: body.maintenance.message ?? null,
              },
            }
          : {}),
      }),
    );
  }

  @Post('broadcast/preview')
  @HttpCode(200)
  async preview(
    @Body() body: PlatformBroadcastPreviewDto,
  ): Promise<DataEnvelope<BroadcastPreview>> {
    return data(await this.service.preview(body.segment));
  }

  @Post('broadcast')
  @HttpCode(202)
  async send(
    @Req() req: RequestWithPlatformAdmin,
    @Body() body: PlatformBroadcastDto,
  ): Promise<DataEnvelope<{ sent: number }>> {
    return data(await this.service.send(req.platformAdmin!, body));
  }
}
