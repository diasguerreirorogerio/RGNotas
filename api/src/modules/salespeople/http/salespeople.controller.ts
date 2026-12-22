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
import type { Response } from 'express';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { CompanyService } from '@/modules/company/application/company.service';
import { data } from '@/shared/http/response';
import { SalespeopleService } from '../application/salespeople.service';
import type { SalespersonInput, SalespersonScope } from '../domain/salesperson';
import {
  CommissionsQueryDto,
  LinkSaleDto,
  SalespersonDto,
} from './salespeople.dto';

function input(body: SalespersonDto): SalespersonInput {
  return {
    name: body.name.trim(),
    commissionPercent: body.commissionPercent.toFixed(2),
    active: body.active,
    memberEmail:
      body.memberEmail === undefined
        ? undefined
        : body.memberEmail?.trim().toLowerCase() || null,
    maxDiscountPercent:
      body.maxDiscountPercent === undefined
        ? undefined
        : (body.maxDiscountPercent?.toFixed(2) ?? null),
    monthlyGoalCents: body.monthlyGoalCents,
  };
}

/** Salespeople of a company and their commission (dashboard only, not part of the public API). */
@Controller('companies/:companyId/salespeople')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class SalespeopleController {
  constructor(
    private readonly salespeople: SalespeopleService,
    private readonly companies: CompanyService,
  ) {}

  /** The company must belong to the active tenant and environment (404 otherwise). */
  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<SalespersonScope> {
    const auth = req.authContext!;
    const environment = executionEnvironment(auth);
    await this.companies.findById(companyId, auth.activeTenantId, environment);
    return { tenantId: auth.activeTenantId, environment, companyId };
  }

  @Get()
  @RequirePermission('nfe.documents.view')
  async list(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.salespeople.list(await this.scope(companyId, req)));
  }

  @Get('commissions')
  @RequirePermission('nfe.documents.view')
  async commissions(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: CommissionsQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(
      await this.salespeople.commissions(
        await this.scope(companyId, req),
        query.month,
      ),
    );
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('nfe.documents.issue')
  async create(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() body: SalespersonDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.salespeople.create(
        await this.scope(companyId, req),
        input(body),
      ),
    );
  }

  @Put(':id')
  @RequirePermission('nfe.documents.issue')
  async update(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SalespersonDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.salespeople.update(
        await this.scope(companyId, req),
        id,
        input(body),
      ),
    );
  }

  /** Called by the counter after the sale; the sale never depends on it. */
  @Post(':id/sales')
  @HttpCode(204)
  @RequirePermission('nfe.documents.issue')
  async link(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: LinkSaleDto,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.salespeople.link(
      await this.scope(companyId, req),
      id,
      body.nfeDocumentId,
    );
  }
}
