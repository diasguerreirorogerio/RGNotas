import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { CompanyService } from '@/modules/company/application/company.service';
import { data } from '@/shared/http/response';
import { FiscalEventsService } from '../application/fiscal-events.service';
import type { FiscalEventScope } from '../domain/fiscal-event';
import {
  ListFiscalEventsQueryDto,
  SetFiscalEventsDigestDto,
} from './fiscal-events.dto';

/**
 * Dashboard → Notas → Eventos: one list of what happened to the company's notes, issued or
 * received, with the counters that ask for something. Read only, out of the public API.
 */
@Controller('companies/:companyId/fiscal-events')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class FiscalEventsController {
  constructor(
    private readonly events: FiscalEventsService,
    private readonly companies: CompanyService,
  ) {}

  /** The company must belong to the active tenant and environment; each source needs its view. */
  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<FiscalEventScope> {
    const auth = req.authContext!;
    const environment = executionEnvironment(auth);
    await this.companies.findById(companyId, auth.activeTenantId, environment);
    const can = (permission: string) => auth.permissions.includes(permission);
    return {
      tenantId: auth.activeTenantId,
      environment,
      companyId,
      sees: {
        nfe: can('nfe.documents.view'),
        nfse: can('nfse.invoices.view'),
      },
    };
  }

  @Get()
  @RequirePermission(['nfe.documents.view', 'nfse.invoices.view'])
  async list(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: ListFiscalEventsQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const result = await this.events.list(await this.scope(companyId, req), {
      from: query.from,
      to: query.to,
      direction: query.direction,
      model: query.model,
      status: query.status,
      eventTypes: query.types,
      search: query.q,
      actionable: query.actionable,
      page,
      pageSize,
    });
    return data({ ...result, page, pageSize });
  }

  @Get('summary')
  @RequirePermission(['nfe.documents.view', 'nfse.invoices.view'])
  async summary(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.events.summary(await this.scope(companyId, req)));
  }

  /** Saúde da busca: the state of each reading and of the certificate. Read only. */
  @Get('health')
  @RequirePermission(['nfe.documents.view', 'nfse.invoices.view'])
  async health(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.events.health(await this.scope(companyId, req)));
  }

  /** "Resumo diário por e-mail": the admins get one e-mail a day when something happened. */
  @Put('digest')
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  async setDigest(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() dto: SetFiscalEventsDigestDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.events.setDigest(await this.scope(companyId, req), dto.digest),
    );
  }
}
