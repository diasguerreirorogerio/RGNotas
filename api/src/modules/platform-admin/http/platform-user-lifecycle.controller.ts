import {
  Body,
  Controller,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CookiePolicyService } from '@/modules/auth/application/cookie-policy.service';
import { data, type DataEnvelope } from '@/shared/http/response';
import { PlatformAccountDeletionService } from '../application/platform-account-deletion.service';
import { PlatformImpersonationService } from '../application/platform-impersonation.service';
import type { AccountDeletionResult } from '../infra/platform-account-deletion.repository';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import {
  PlatformAccountDeletionDto,
  PlatformAccountReasonDto,
  PlatformImpersonationDto,
} from './platform-account.dto';
import { ParsePlatformUserIdPipe } from './platform-user-detail.controller';

/**
 * Admin → Usuários: "Ver como o cliente", "Excluir conta (LGPD)" and "Remover verificação em duas
 * etapas" (cloud and self-hosted).
 */
@PlatformAdminRoute()
@Controller('platform/users')
export class PlatformUserLifecycleController {
  constructor(
    private readonly impersonation: PlatformImpersonationService,
    private readonly deletion: PlatformAccountDeletionService,
    private readonly cookies: CookiePolicyService,
  ) {}

  /** Sets the read-only session cookie; the admin's own session stays as it is. */
  @Post(':id/impersonate')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async impersonate(
    @Req() req: RequestWithPlatformAdmin,
    @Param('id', ParsePlatformUserIdPipe) id: string,
    @Body() body: PlatformImpersonationDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DataEnvelope<{ expiresAt: string }>> {
    const { sessionToken, expiresAt } = await this.impersonation.start(
      req.platformAdmin!,
      id,
      body.tenantId,
      body.reason,
    );
    this.cookies.set(res, 'impersonation', sessionToken, expiresAt);
    return data({ expiresAt: expiresAt.toISOString() });
  }

  @Post(':id/two-factor/reset')
  @HttpCode(200)
  async resetTwoFactor(
    @Req() req: RequestWithPlatformAdmin,
    @Param('id', ParsePlatformUserIdPipe) id: string,
    @Body() body: PlatformAccountReasonDto,
  ): Promise<DataEnvelope<{ removed: boolean }>> {
    return data(
      await this.deletion.resetTwoFactor(req.platformAdmin!, id, body.reason),
    );
  }

  @Post(':id/delete')
  @HttpCode(200)
  async delete(
    @Req() req: RequestWithPlatformAdmin,
    @Param('id', ParsePlatformUserIdPipe) id: string,
    @Body() body: PlatformAccountDeletionDto,
  ): Promise<DataEnvelope<AccountDeletionResult & { deletedAt: string }>> {
    return data(
      await this.deletion.delete(req.platformAdmin!, id, {
        reason: body.reason,
        confirmEmail: body.confirmEmail,
      }),
    );
  }
}
