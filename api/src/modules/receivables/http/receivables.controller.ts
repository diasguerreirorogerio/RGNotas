import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  Optional,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import { RoutePermissionService } from '@/modules/auth/application/route-permission.service';
import type { TenantPermission } from '@/modules/auth/domain/permission';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequireDocumentPermission } from '@/modules/auth/require-permission.decorator';
import { AccountAuditRecorder } from '@/modules/account-audit/domain/account-audit';
import { recordSafely } from '@/shared/audit/record-safely';
import { data } from '@/shared/http/response';
import {
  PixChargeService,
  type DocumentGuard,
} from '../application/pix-charge.service';
import { ReceivablesService } from '../application/receivables.service';
import {
  CreateReceivableDto,
  ListReceivablesQueryDto,
  MarkReceivablePaidDto,
  SetReceivableRemindDto,
} from './receivables.dto';

const ISSUE = {
  nfse: 'nfse.invoices.issue',
  nfe: 'nfe.documents.issue',
} as const;
const VIEW = { nfse: 'nfse.invoices.view', nfe: 'nfe.documents.view' } as const;

/** Dashboard → Contas a receber. */
@Controller()
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class ReceivablesController {
  private readonly permissions = new RoutePermissionService();

  constructor(
    private readonly receivables: ReceivablesService,
    private readonly charges: PixChargeService,
    @Optional() private readonly audit?: AccountAuditRecorder,
  ) {}

  /** Account audit: "Recebi" and cancelling a receivable (the invoice itself is untouched). */
  private async record(
    req: RequestWithAuthContext,
    action: 'receivable.paid' | 'receivable.cancelled',
    id: string,
    view?: { customerName: string | null; amountCents: number },
  ) {
    if (!this.audit) return;
    const auth = req.authContext!;
    await recordSafely(this.audit, {
      tenantId: auth.activeTenantId,
      environment: executionEnvironment(auth),
      action,
      target: { type: 'receivable', id, label: view?.customerName ?? null },
      metadata: view ? { amountCents: view.amountCents } : {},
    });
  }

  private allows(req: RequestWithAuthContext, permission: TenantPermission) {
    return this.permissions.hasPermission(req.authContext!, permission);
  }

  private guard(
    req: RequestWithAuthContext,
    gate: { nfse: TenantPermission; nfe: TenantPermission },
  ): DocumentGuard {
    return (type) => {
      const permission = type === 'nfse' ? gate.nfse : gate.nfe;
      if (!this.allows(req, permission))
        throw new ForbiddenException({
          code: 'PERMISSION_DENIED',
          message: `One of these permissions is required: "${permission}"`,
        });
    };
  }

  @Get('receivables')
  @RequireDocumentPermission(VIEW)
  async list(
    @Query() query: ListReceivablesQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const auth = req.authContext!;
    return data(
      await this.receivables.list(
        auth.activeTenantId,
        executionEnvironment(auth),
        query,
      ),
    );
  }

  /** A receivable without Pix: the note is paid some other way (cash, transfer, card, boleto). */
  @Post('invoices/:id/receivable')
  @HttpCode(200)
  @RequireDocumentPermission(ISSUE)
  async create(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreateReceivableDto,
    @Req() req: RequestWithAuthContext,
  ) {
    const auth = req.authContext!;
    const result = await this.charges.create(
      id,
      auth.activeTenantId,
      executionEnvironment(auth),
      { ...(dto ?? {}), pix: false },
      this.guard(req, ISSUE),
    );
    return data(result);
  }

  @Post('receivables/:id/paid')
  @HttpCode(200)
  @RequireDocumentPermission(ISSUE)
  async markPaid(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: MarkReceivablePaidDto,
    @Req() req: RequestWithAuthContext,
  ) {
    const auth = req.authContext!;
    const view = await this.receivables.markPaid(
      id,
      auth.activeTenantId,
      executionEnvironment(auth),
      dto?.paidAt,
      this.guard(req, ISSUE),
    );
    await this.record(req, 'receivable.paid', id, view);
    return data(view);
  }

  @Patch('receivables/:id')
  @RequireDocumentPermission(ISSUE)
  async setRemind(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SetReceivableRemindDto,
    @Req() req: RequestWithAuthContext,
  ) {
    const auth = req.authContext!;
    return data(
      await this.receivables.setRemind(
        id,
        auth.activeTenantId,
        executionEnvironment(auth),
        dto.remind,
        this.guard(req, ISSUE),
      ),
    );
  }

  @Delete('receivables/:id')
  @HttpCode(200)
  @RequireDocumentPermission(ISSUE)
  async cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    const auth = req.authContext!;
    await this.receivables.cancel(
      id,
      auth.activeTenantId,
      executionEnvironment(auth),
      this.guard(req, ISSUE),
    );
    await this.record(req, 'receivable.cancelled', id);
    return data(null);
  }
}
