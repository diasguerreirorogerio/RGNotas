import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Put,
  Req,
  UseGuards,
  Optional,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { AccountAuditRecorder } from '@/modules/account-audit/domain/account-audit';
import { recordSafely } from '@/shared/audit/record-safely';
import { data } from '@/shared/http/response';
import { PixAccountService } from '../application/pix-account.service';
import {
  ConnectEfiPixAccountDto,
  ConnectPixAccountDto,
} from './receivables.dto';

type SessionRequest = RequestWithAuthContext & {
  authMode?: string;
  authSession?: { impersonatorUserId?: string | null };
};

/** Payment credentials are changed only by the person in the dashboard: no MCP, no "view as". */
function assertOwnSession(req: SessionRequest): void {
  if (req.authContext?.mcpConnectionId || req.authSession?.impersonatorUserId)
    throw new ForbiddenException({
      code: 'PIX_ACCOUNT_SESSION_REQUIRED',
      message:
        'Only the account owner, signed in to the dashboard, can change this',
    });
}

/** Settings → Recebimento por Pix (Woovi or Efí). */
@Controller('pix-account')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class PixAccountController {
  constructor(
    private readonly accounts: PixAccountService,
    @Optional() private readonly audit?: AccountAuditRecorder,
  ) {}

  /** Account audit: who connected or removed the receiving account (never the credentials). */
  private async record(
    auth: NonNullable<SessionRequest['authContext']>,
    action: 'pix_account.connected' | 'pix_account.disconnected',
    provider?: string,
  ) {
    if (!this.audit) return;
    await recordSafely(this.audit, {
      tenantId: auth.activeTenantId,
      environment: executionEnvironment(auth),
      action,
      target: {
        type: 'pix_account',
        label:
          provider === 'efi' ? 'Efí' : provider === 'woovi' ? 'Woovi' : null,
      },
      metadata: provider ? { provider } : {},
    });
  }

  @Get()
  @RequirePermission('settings.manage')
  @Header('Cache-Control', 'no-store')
  async view(@Req() req: SessionRequest) {
    const auth = req.authContext!;
    return data(
      await this.accounts.view(auth.activeTenantId, executionEnvironment(auth)),
    );
  }

  @Put()
  @RequirePermission('settings.manage')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async connect(@Req() req: SessionRequest, @Body() dto: ConnectPixAccountDto) {
    assertOwnSession(req);
    const auth = req.authContext!;
    const view = await this.accounts.connect(
      auth.activeTenantId,
      executionEnvironment(auth),
      dto.appId,
    );
    await this.record(auth, 'pix_account.connected', 'woovi');
    return data(view);
  }

  @Put('efi')
  @RequirePermission('settings.manage')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async connectEfi(
    @Req() req: SessionRequest,
    @Body() dto: ConnectEfiPixAccountDto,
  ) {
    assertOwnSession(req);
    const auth = req.authContext!;
    const view = await this.accounts.connectEfi(
      auth.activeTenantId,
      executionEnvironment(auth),
      dto,
    );
    await this.record(auth, 'pix_account.connected', 'efi');
    return data(view);
  }

  @Delete()
  @HttpCode(204)
  @RequirePermission('settings.manage')
  async disconnect(@Req() req: SessionRequest) {
    assertOwnSession(req);
    const auth = req.authContext!;
    await this.accounts.disconnect(
      auth.activeTenantId,
      executionEnvironment(auth),
    );
    await this.record(auth, 'pix_account.disconnected');
  }
}
