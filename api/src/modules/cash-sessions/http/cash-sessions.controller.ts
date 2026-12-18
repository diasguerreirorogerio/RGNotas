import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import type {
  AuthContext,
  RequestWithAuthContext,
} from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { data } from '@/shared/http/response';
import {
  CashSessionsService,
  type CashActor,
} from '../application/cash-sessions.service';
import type { CashSessionScope } from '../domain/cash-session';
import {
  AttachCashNoteDto,
  CashMovementDto,
  CloseCashSessionDto,
  OpenCashSessionDto,
} from './cash-sessions.dto';

const blank = (value?: string): string | null => value?.trim() || null;

/** "100" and "100.5" are stored as 100.00 and 100.50. */
const amount = (value: string): string => Number(value).toFixed(2);

/** Dashboard → Venda rápida → Caixa. Panel only: a register belongs to a person. */
@Controller('companies/:companyId/cash-sessions')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class CashSessionsController {
  constructor(private readonly sessions: CashSessionsService) {}

  private scope(req: RequestWithAuthContext): CashSessionScope {
    const auth = req.authContext!;
    return {
      tenantId: auth.activeTenantId,
      environment: executionEnvironment(auth),
    };
  }

  private actor(req: RequestWithAuthContext): CashActor {
    const auth: AuthContext = req.authContext!;
    if (!auth.authUserId)
      throw new BadRequestException({
        code: 'CASH_SESSION_NEEDS_PERSON',
        message: 'A cash register is opened by a signed-in person',
      });
    return { authUserId: auth.authUserId };
  }

  @Get()
  @RequirePermission('nfe.documents.view')
  async list(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.sessions.list(this.scope(req), companyId));
  }

  @Get('current')
  @RequirePermission('nfe.documents.issue')
  async current(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(
      await this.sessions.current(this.scope(req), this.actor(req), companyId),
    );
  }

  @Get(':id')
  @RequirePermission('nfe.documents.view')
  async detail(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.sessions.detail(this.scope(req), companyId, id));
  }

  @Post()
  @RequirePermission('nfe.documents.issue')
  async open(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() body: OpenCashSessionDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.sessions.open(
        this.scope(req),
        this.actor(req),
        companyId,
        amount(body.openingFloat),
      ),
    );
  }

  @Post(':id/movements')
  @RequirePermission('nfe.documents.issue')
  async move(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: CashMovementDto,
    @Req() req: RequestWithAuthContext,
  ) {
    const value = amount(body.amount);
    if (Number(value) <= 0)
      throw new BadRequestException({
        code: 'CASH_AMOUNT_ZERO',
        message: 'amount must be more than zero',
      });
    return data(
      await this.sessions.move(
        this.scope(req),
        this.actor(req),
        companyId,
        id,
        {
          kind: body.kind,
          amount: value,
          note: blank(body.note),
        },
      ),
    );
  }

  @Post(':id/notes')
  @HttpCode(204)
  @RequirePermission('nfe.documents.issue')
  async attach(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: AttachCashNoteDto,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.sessions.attach(
      this.scope(req),
      companyId,
      id,
      body.nfeDocumentId,
    );
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async close(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: CloseCashSessionDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.sessions.close(
        this.scope(req),
        this.actor(req),
        companyId,
        id,
        {
          countedCash: amount(body.countedCash),
          note: blank(body.note),
        },
      ),
    );
  }
}
