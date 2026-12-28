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
import { LoyaltyService } from '../application/loyalty.service';
import type { LoyaltyScope } from '../domain/loyalty';
import {
  LoyaltyAdjustDto,
  LoyaltyEarnDto,
  LoyaltyProgramDto,
  LoyaltyRedeemDto,
} from './loyalty.dto';

/** Cashback de fidelidade of a company (dashboard only, not part of the public API). */
@Controller('companies/:companyId/loyalty')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class LoyaltyController {
  constructor(
    private readonly loyalty: LoyaltyService,
    private readonly companies: CompanyService,
  ) {}

  /** The company must belong to the active tenant and environment (404 otherwise). */
  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<LoyaltyScope> {
    const auth = req.authContext!;
    const environment = executionEnvironment(auth);
    await this.companies.findById(companyId, auth.activeTenantId, environment);
    return { tenantId: auth.activeTenantId, environment, companyId };
  }

  @Get()
  @RequirePermission('nfe.documents.view')
  async program(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.loyalty.program(await this.scope(companyId, req)));
  }

  @Put()
  @RequirePermission('nfe.documents.issue')
  async save(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() body: LoyaltyProgramDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.loyalty.saveProgram(await this.scope(companyId, req), {
        active: body.active,
        cashbackPercent: body.cashbackPercent.toFixed(2),
      }),
    );
  }

  @Get('customers/:taxId')
  @RequirePermission('nfe.documents.view')
  async customer(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('taxId') taxId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(
      await this.loyalty.customer(await this.scope(companyId, req), taxId),
    );
  }

  /** Called by the counter after the sale; the sale never depends on it. */
  @Post('earn')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async earn(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() body: LoyaltyEarnDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.loyalty.earn(
        await this.scope(companyId, req),
        body.nfeDocumentId,
      ),
    );
  }

  @Post('redeem')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async redeem(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() body: LoyaltyRedeemDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.loyalty.redeem(
        await this.scope(companyId, req),
        body.nfeDocumentId,
        body.amountCents,
      ),
    );
  }

  /** Manual credit (positive) or debit (negative) with a reason. */
  @Post('customers/:taxId/adjust')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async adjust(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('taxId') taxId: string,
    @Body() body: LoyaltyAdjustDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.loyalty.adjust(
        await this.scope(companyId, req),
        taxId,
        body.amountCents,
        body.description,
      ),
    );
  }

  /** What the company owes its customers today and what moved in the month (`?month=YYYY-MM`). */
  @Get('summary')
  @RequirePermission('nfe.documents.view')
  async summary(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query('month') month: string | undefined,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(
      await this.loyalty.summary(await this.scope(companyId, req), month ?? ''),
    );
  }
}
