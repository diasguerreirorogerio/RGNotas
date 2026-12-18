import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import { data } from '@/shared/http/response';
import { ProductSalesService } from '../application/product-sales.service';
import { ProductSalesQuery } from './product-sales.dto';

/** Produtos → Vendas por produto, only in the dashboard (not on the public API). */
@ApiExcludeController()
@UseGuards(ExecutionEnvironmentGuard)
@Controller('companies/:companyId/product-sales')
export class ProductSalesController {
  constructor(private readonly sales: ProductSalesService) {}

  @Get()
  @RequirePermission('nfe.documents.view')
  report(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: ProductSalesQuery,
    @Req() req: RequestWithAuthContext,
  ) {
    const auth = req.authContext!;
    return this.sales
      .report(
        companyId,
        auth.activeTenantId,
        executionEnvironment(auth),
        query.from,
        query.to,
      )
      .then(data);
  }
}
