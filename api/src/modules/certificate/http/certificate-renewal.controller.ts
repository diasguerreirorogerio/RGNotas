import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { ApiKeyEndpoint } from '@/modules/auth/api-key-endpoint.decorator';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import { CertificateService } from '../application/certificate.service';

/** Across every company of the account: whose A1 certificate needs a new upload. */
@UseGuards(ExecutionEnvironmentGuard)
@ApiTags('certificates')
@Controller('certificates')
export class CertificateRenewalController {
  constructor(private readonly certService: CertificateService) {}

  @Get('expiring')
  @ApiKeyEndpoint()
  @RequirePermission('nfse.certificates.view')
  @ApiOperation({
    summary: 'Companies whose certificate expires within 30 days',
  })
  async expiring(@Req() req: RequestWithAuthContext) {
    const rows = await this.certService.needingRenewal(
      req.authContext!.activeTenantId,
      executionEnvironment(req.authContext!),
    );
    return rows.map((row) => ({
      companyId: row.companyId,
      companyName: row.companyName,
      validUntil: row.validUntil.toISOString(),
      daysLeft: row.daysLeft,
      expired: row.expired,
    }));
  }
}
