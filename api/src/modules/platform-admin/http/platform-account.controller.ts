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
import { PlatformAccountService } from '../application/platform-account.service';
import type { PlatformAccountNote } from '../platform-admin.contract';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import {
  PlatformAccountNoteDto,
  PlatformAccountReasonDto,
  PlatformNfeLiveDto,
} from './platform-account.dto';

const tenantIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new NotFoundException({
      code: 'RESOURCE_NOT_FOUND',
      message: 'Resource not found',
    }),
});

/** Admin → Usuários: suspend, reactivate and annotate an account (cloud and self-hosted). */
@PlatformAdminRoute()
@Controller('platform/tenants')
export class PlatformAccountController {
  constructor(private readonly accounts: PlatformAccountService) {}

  @Post(':tenantId/suspend')
  @HttpCode(200)
  async suspend(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', tenantIdPipe) tenantId: string,
    @Body() body: PlatformAccountReasonDto,
  ): Promise<DataEnvelope<{ suspendedAt: string; reason: string | null }>> {
    return data(
      await this.accounts.suspend(req.platformAdmin!, tenantId, body.reason),
    );
  }

  @Post(':tenantId/reactivate')
  @HttpCode(200)
  async reactivate(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', tenantIdPipe) tenantId: string,
    @Body() body: PlatformAccountReasonDto,
  ): Promise<DataEnvelope<{ suspendedAt: null }>> {
    return data(
      await this.accounts.reactivate(req.platformAdmin!, tenantId, body.reason),
    );
  }

  @Post(':tenantId/nfe-live')
  @HttpCode(200)
  async nfeLive(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', tenantIdPipe) tenantId: string,
    @Body() body: PlatformNfeLiveDto,
  ): Promise<DataEnvelope<{ nfeLiveEnabledAt: string | null }>> {
    return data(
      await this.accounts.setNfeLive(
        req.platformAdmin!,
        tenantId,
        body.enabled,
        body.reason,
      ),
    );
  }

  @Post(':tenantId/notes')
  @HttpCode(201)
  async note(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', tenantIdPipe) tenantId: string,
    @Body() body: PlatformAccountNoteDto,
  ): Promise<DataEnvelope<PlatformAccountNote>> {
    return data(
      await this.accounts.addNote(req.platformAdmin!, tenantId, body.body),
    );
  }
}
