import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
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
import { PayablesService } from '../application/payables.service';
import type { PayableScope } from '../domain/payable';
import { CreatePayableDto, ListPayablesQueryDto } from './payables.dto';

/** Contas a pagar of a company (dashboard only, not part of the public API). */
@Controller('companies/:companyId/payables')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class PayablesController {
  constructor(
    private readonly payables: PayablesService,
    private readonly companies: CompanyService,
  ) {}

  /** The company must belong to the active tenant and environment (404 otherwise). */
  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<PayableScope> {
    const auth = req.authContext!;
    const environment = executionEnvironment(auth);
    await this.companies.findById(companyId, auth.activeTenantId, environment);
    return { tenantId: auth.activeTenantId, environment, companyId };
  }

  @Get()
  @RequirePermission('nfe.documents.view')
  async list(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: ListPayablesQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const scope = await this.scope(companyId, req);
    const [items, summary] = await Promise.all([
      this.payables.list(scope, query),
      this.payables.summary(scope),
    ]);
    return data({ items, summary });
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('nfe.documents.issue')
  async create(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() body: CreatePayableDto,
    @Req() req: RequestWithAuthContext,
  ) {
    const scope = await this.scope(companyId, req);
    return data(
      await this.payables.create(scope, {
        supplierName: body.supplierName.trim(),
        supplierTaxId: body.supplierTaxId ?? null,
        description: body.description?.trim() || null,
        installment: body.installment?.trim() || null,
        dueDate: body.dueDate,
        amount: body.amount.toFixed(2),
      }),
    );
  }

  /** Reads the installments of the purchase notes with the full XML; nothing goes to the SEFAZ. */
  @Post('import')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async importFromPurchaseNotes(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
  ) {
    const scope = await this.scope(companyId, req);
    return data(await this.payables.importFromPurchaseNotes(scope));
  }

  @Post(':id/paid')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async markPaid(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.payables.markPaid(await this.scope(companyId, req), id),
    );
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async reopen(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.payables.reopen(await this.scope(companyId, req), id),
    );
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async cancel(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.payables.cancel(await this.scope(companyId, req), id),
    );
  }
}
