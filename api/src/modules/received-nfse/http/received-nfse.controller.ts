import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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
import { ReceivedNfseService } from '../application/received-nfse.service';
import type { ReceivedNfseScope } from '../domain/received-nfse';
import { ListReceivedNfseQueryDto } from './received-nfse.dto';

/**
 * Dashboard → NFS-e → Recebidas: the NFS-e other providers issued to the company, as the national
 * portal distributed them. Read only, out of the public API; it never asks the portal anything.
 */
@Controller('companies/:companyId/received-nfse')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class ReceivedNfseController {
  constructor(
    private readonly received: ReceivedNfseService,
    private readonly companies: CompanyService,
  ) {}

  /** The company must belong to the active tenant and environment. */
  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<ReceivedNfseScope> {
    const auth = req.authContext!;
    const environment = executionEnvironment(auth);
    await this.companies.findById(companyId, auth.activeTenantId, environment);
    return { tenantId: auth.activeTenantId, environment, companyId };
  }

  @Get()
  @RequirePermission('nfse.invoices.view')
  async list(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: ListReceivedNfseQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const result = await this.received.list(await this.scope(companyId, req), {
      from: query.from,
      to: query.to,
      q: query.q,
      page,
      pageSize,
    });
    return data({ ...result, page, pageSize });
  }

  /** The XML of the note or of one of its events, as the portal distributed it. */
  @Get(':documentId/xml')
  @RequirePermission('nfse.invoices.view')
  async xml(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('documentId', new ParseUUIDPipe()) documentId: string,
    @Req() req: RequestWithAuthContext,
    @Res() res: Response,
  ) {
    const file = await this.received.xml(
      await this.scope(companyId, req),
      documentId,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
    res.send(file.xml);
  }
}
