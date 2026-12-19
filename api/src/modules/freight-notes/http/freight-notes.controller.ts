import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { CompanyService } from '@/modules/company/application/company.service';
import { data } from '@/shared/http/response';
import { FreightNotesService } from '../application/freight-notes.service';
import type { FreightScope, FreightXml } from '../domain/freight-note';
import {
  ListFreightNotesQueryDto,
  SetFreightAutoSyncDto,
} from './freight-notes.dto';

const ISSUE = ['nfse.invoices.issue', 'nfe.documents.issue'] as const;

/**
 * Dashboard → Produtos → CT-e de frete: the CT-e the Ambiente Nacional distributes to the company.
 * Kept out of the public API.
 */
@Controller('companies/:companyId/freight-notes')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class FreightNotesController {
  constructor(
    private readonly freight: FreightNotesService,
    private readonly companies: CompanyService,
  ) {}

  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<FreightScope> {
    const auth = req.authContext!;
    const environment = executionEnvironment(auth);
    await this.companies.findById(companyId, auth.activeTenantId, environment);
    return { tenantId: auth.activeTenantId, environment, companyId };
  }

  @Get()
  @RequirePermission('nfe.documents.view')
  async list(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: ListFreightNotesQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const scope = await this.scope(companyId, req);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const [result, sync] = await Promise.all([
      this.freight.list(scope, {
        from: query.from,
        to: query.to,
        takerOnly: query.takerOnly,
        page,
        pageSize,
      }),
      this.freight.syncState(scope),
    ]);
    return data({ ...result, page, pageSize, sync });
  }

  /** "Buscar agora": reads what is new (respects the one-hour wait). */
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('sync')
  @HttpCode(200)
  @RequirePermission([...ISSUE])
  async sync(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(await this.freight.sync(await this.scope(companyId, req)));
  }

  @Put('auto-sync')
  @RequirePermission([...ISSUE])
  async setAutoSync(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() dto: SetFreightAutoSyncDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.freight.setAutoSync(
        await this.scope(companyId, req),
        dto.autoSync,
      ),
    );
  }

  @Get('events/:eventId/xml')
  @RequirePermission('nfe.documents.view')
  async eventXml(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
    @Req() req: RequestWithAuthContext,
    @Res() res: Response,
  ) {
    send(
      res,
      await this.freight.eventXml(await this.scope(companyId, req), eventId),
    );
  }

  @Get(':noteId/xml')
  @RequirePermission('nfe.documents.view')
  async noteXml(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('noteId', new ParseUUIDPipe()) noteId: string,
    @Req() req: RequestWithAuthContext,
    @Res() res: Response,
  ) {
    send(
      res,
      await this.freight.noteXml(await this.scope(companyId, req), noteId),
    );
  }
}

function send(res: Response, file: FreightXml): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
  res.send(file.xml);
}
