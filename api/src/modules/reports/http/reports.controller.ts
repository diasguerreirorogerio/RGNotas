import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiKeyEndpoint } from '@/modules/auth/api-key-endpoint.decorator';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import { data } from '@/shared/http/response';
import { RevenueReportService } from '../application/revenue-report.service';
import { RevenueReportQuery } from './revenue-report.dto';

/**
 * Dashboard → Relatórios, also on the public API. Follows the fiscal environment chosen in the
 * dashboard, or the environment of the API key.
 */
@UseGuards(ExecutionEnvironmentGuard)
@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: RevenueReportService) {}

  @Get('revenue')
  @ApiKeyEndpoint()
  @RequirePermission('nfse.invoices.view')
  @ApiOperation({
    summary:
      'Revenue of the authorized notes by month, customer and service/product',
    description:
      'Only authorized notes (cancelled ones are left out), by issue date in America/Sao_Paulo, at most 731 days. NFS-e by service value, NF-e and NFC-e by vNF; each product line by its value less discount plus freight, insurance and other costs. Up to 1000 customers and 1000 services/products, largest first. Also the same totals for the period just before (whole months compare with whole months), the taxes on the notes (ISS, withholdings, approximate taxes, Simples credit) and, for one company in the Simples Nacional, an estimate of the DAS per month.',
  })
  revenue(
    @Query() query: RevenueReportQuery,
    @Req() req: RequestWithAuthContext,
  ) {
    const auth = req.authContext!;
    return this.reports
      .revenue(auth.activeTenantId, executionEnvironment(auth), {
        from: query.from,
        to: query.to,
        companyId: query.companyId ?? null,
        type: query.type ?? 'all',
        serviceAnnex: query.serviceAnnex,
        productAnnex: query.productAnnex,
      })
      .then(data);
  }
}
