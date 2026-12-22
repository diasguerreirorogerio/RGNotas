import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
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
import { PriceRulesService } from '../application/price-rules.service';
import type { PriceRuleScope } from '../domain/price-rule';
import { PriceRuleDto } from './price-rules.dto';

const text = (value: number | null): string | null =>
  value === null || value === undefined ? null : String(value);

/** Atacado and promotional prices of the products (dashboard only, not part of the public API). */
@Controller('companies/:companyId/price-rules')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class PriceRulesController {
  constructor(
    private readonly rules: PriceRulesService,
    private readonly companies: CompanyService,
  ) {}

  /** The company must belong to the active tenant and environment (404 otherwise). */
  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<PriceRuleScope> {
    const auth = req.authContext!;
    await this.companies.findById(
      companyId,
      auth.activeTenantId,
      executionEnvironment(auth),
    );
    return { tenantId: auth.activeTenantId, companyId };
  }

  @Get()
  @RequirePermission(['nfse.invoices.view', 'nfe.documents.view'])
  async list(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.rules.list(await this.scope(companyId, req)));
  }

  @Put(':productId')
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  async save(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() body: PriceRuleDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.rules.save(await this.scope(companyId, req), productId, {
        wholesalePrice: text(body.wholesalePrice),
        wholesaleMinQuantity: text(body.wholesaleMinQuantity),
        promoPrice: text(body.promoPrice),
        promoStartsOn: body.promoStartsOn ?? null,
        promoEndsOn: body.promoEndsOn ?? null,
      }),
    );
  }
}
