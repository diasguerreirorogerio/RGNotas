import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
import { ExecutionEnvironmentGuard } from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { CompanyService } from '@/modules/company/application/company.service';
import { data } from '@/shared/http/response';
import { FieldSalesService } from '../application/field-sales.service';
import type { FieldSalesScope } from '../domain/field-sales';
import { AssignCustomerDto, PhotoDto, TeamQueryDto } from './field-sales.dto';
import { fieldSalesScope, requiredTaxId } from './field-sales.controller';

/** Dashboard → Equipe de vendas: results, customers of each salesperson and the catalog photos. */
@Controller('companies/:companyId/sales-team')
@UseGuards(ExecutionEnvironmentGuard)
@RequirePermission('field_sales.manage')
@ApiExcludeController()
export class SalesTeamController {
  constructor(
    private readonly sales: FieldSalesService,
    private readonly companies: CompanyService,
  ) {}

  /** The company must belong to the active tenant and environment (404 otherwise). */
  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<FieldSalesScope> {
    const scope = fieldSalesScope(req, companyId);
    await this.companies.findById(companyId, scope.tenantId, scope.environment);
    return scope;
  }

  @Get()
  async team(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: TeamQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(
      await this.sales.team(await this.scope(companyId, req), query.month),
    );
  }

  @Get('customers')
  async customers(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.sales.portfolio(await this.scope(companyId, req)));
  }

  @Put('customers/:taxId')
  @HttpCode(204)
  async assign(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('taxId') taxId: string,
    @Body() body: AssignCustomerDto,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.sales.assign(
      await this.scope(companyId, req),
      requiredTaxId(taxId),
      {
        salespersonId: body.salespersonId ?? null,
        weekdays: body.weekdays,
        position: body.position,
      },
    );
  }

  @Get('products')
  async products(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.sales.products(await this.scope(companyId, req)));
  }

  @Put('products/:productId/photo')
  async savePhoto(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() body: PhotoDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.sales.savePhoto(
        await this.scope(companyId, req),
        productId,
        Buffer.from(body.content, 'base64'),
      ),
    );
  }

  @Delete('products/:productId/photo')
  @HttpCode(204)
  async removePhoto(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.sales.removePhoto(await this.scope(companyId, req), productId);
  }
}
