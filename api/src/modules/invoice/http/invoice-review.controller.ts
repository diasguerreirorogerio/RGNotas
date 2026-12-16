import {
  Body,
  Controller,
  Get,
  HttpCode,
  Optional,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import { ApiKeyEndpoint } from '@/modules/auth/api-key-endpoint.decorator';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { data } from '@/shared/http/response';
import { FiscalPortalBreaker } from '../application/fiscal-portal-breaker';
import {
  AuthorityReachabilityStore,
  type AuthorityReachability,
} from '@/modules/portal-reachability/authority-reachability.store';
import { ICompanyRepository } from '@/modules/company/domain/company.repository';
import { sefazOutages } from '../application/sefaz-status';
import { PortalReachabilityStore } from '@/modules/portal-reachability/reachability.store';
import { InvoiceReviewService } from '../application/invoice-review.service';
import { ReviewInvoicesDto } from './invoice-review.dto';

/** Enough for any account: the UFs, not the companies, decide which SEFAZ matters. */
const SEFAZ_COMPANY_LIMIT = 500;

@UseGuards(ExecutionEnvironmentGuard)
@ApiTags('invoices')
@Controller()
export class InvoiceReviewController {
  constructor(
    private readonly review: InvoiceReviewService,
    private readonly portal: FiscalPortalBreaker,
    private readonly reachability: PortalReachabilityStore,
    private readonly authorityReachability: AuthorityReachabilityStore,
    @Optional() private readonly companies?: ICompanyRepository,
  ) {}

  /** The SEFAZ of the account's companies that is not answering (empty when it cannot be read). */
  private async sefaz(
    req: RequestWithAuthContext,
    probed: AuthorityReachability[],
  ) {
    if (!this.companies) return [];
    try {
      const auth = req.authContext!;
      const environment = executionEnvironment(auth);
      const [companies, breakers] = await Promise.all([
        this.companies.findByTenantId(
          auth.activeTenantId,
          SEFAZ_COMPANY_LIMIT,
          undefined,
          environment,
        ),
        this.portal.authorities(),
      ]);
      return sefazOutages(
        companies.map((company) => company.addressState),
        environment,
        breakers,
        probed,
      );
    } catch {
      return [];
    }
  }

  @Post('invoices/review')
  @HttpCode(202)
  @ApiKeyEndpoint()
  @RequirePermission('nfse.invoices.issue')
  @ApiOperation({
    summary: 'Resolve invoices in manual review (up to 100): retry or discard',
    description:
      'retry sends the invoice again with the same DPS: the portal is asked for that DPS first, so it never issues a second NFS-e. discard rejects the invoice (refunding its credit) only after the portal confirms the DPS was never registered; if the NFS-e exists the invoice becomes authorized. Invoices not in manual_review are skipped. Follow the result through the invoice webhooks.',
  })
  async apply(
    @Body() dto: ReviewInvoicesDto,
    @Req() req: RequestWithAuthContext,
  ) {
    const auth = req.authContext!;
    const results = await this.review.apply(
      auth.activeTenantId,
      executionEnvironment(auth),
      dto.action,
      dto.invoiceIds,
      auth.userId ?? 'api-key',
    );
    return data({ results });
  }

  @Get('fiscal-portal/status')
  @ApiKeyEndpoint()
  @RequirePermission(['nfse.invoices.view', 'nfe.documents.view'])
  @ApiOperation({
    summary:
      'Whether the national NFS-e portal is answering for this environment',
    description:
      'available is false while emission is paused because the portal stopped answering; invoices wait in the queue and are sent once it answers again. connection says what the connection tests see: ok, portal_down (the portal is down), or a problem on the RGNotas side (gov_unreachable_from_us, no_internet, emission_failures); invoices wait in the queue in every case. sefaz lists the SEFAZ authorities of the UFs of the account companies (NF-e model 55 and NFC-e model 65, in this environment) that are not answering: emissions are failing or the last connection test failed; empty when all answer.',
  })
  async portalStatus(@Req() req: RequestWithAuthContext) {
    const [status, connection, authorities, probed] = await Promise.all([
      this.portal.status(executionEnvironment(req.authContext!)),
      this.reachability
        .current()
        .catch((): { state: 'ok'; since: null; ourSide: false } => ({
          state: 'ok',
          since: null,
          ourSide: false,
        })),
      this.portal.authorities(),
      this.authorityReachability.all().catch(() => []),
    ]);
    return data({
      ...status,
      connection: { ...connection, authorities: probed },
      authorities,
      sefaz: await this.sefaz(req, probed),
    });
  }
}
