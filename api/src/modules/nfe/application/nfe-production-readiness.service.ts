import { Inject, Injectable } from '@nestjs/common';
import { CompanyService } from '@/modules/company/application/company.service';
import type { Company } from '@/modules/company/domain/company';
import { CompanyNotFoundError } from '@/modules/company/domain/errors';
import { ICompanyNfeSettingsRepository } from '@/modules/company/domain/company-nfe-settings.repository';
import { NfeEmissionPreconditions } from '@/modules/fiscal-core/application/nfe-emission-preconditions';
import { NfeLiveRelease } from '@/modules/fiscal-core/domain/ports/nfe-live-release.port';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import { NfeHomologationTestsQuery } from '../infra/typeorm-nfe-homologation-tests.query';
import {
  nfeProductionReadiness,
  type NfeProductionReadiness,
} from './nfe-production-readiness';

/**
 * "Produção da NF-e e NFC-e": what is done and what is missing before a company can issue in
 * production. Reads only; it never turns anything on and never calls the SEFAZ.
 */
@Injectable()
export class NfeProductionReadinessService {
  constructor(
    private readonly companies: CompanyService,
    @Inject(ICompanyNfeSettingsRepository)
    private readonly settings: ICompanyNfeSettingsRepository,
    private readonly preconditions: NfeEmissionPreconditions,
    private readonly release: NfeLiveRelease,
    private readonly tests: NfeHomologationTestsQuery,
  ) {}

  async check(
    companyId: string,
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<NfeProductionReadiness> {
    const current = await this.companies.findById(
      companyId,
      tenantId,
      environment,
    );
    const live =
      environment === 'live'
        ? current
        : await this.companies
            .findByTaxId(current.taxId, tenantId, 'live')
            .catch((error: unknown): Company | null => {
              if (error instanceof CompanyNotFoundError) return null;
              throw error;
            });
    const [liveSettings, releasedAt, tests] = await Promise.all([
      live ? this.settings.find(live.id, tenantId) : Promise.resolve(null),
      this.release.releasedAt(tenantId),
      this.tests.count(tenantId, current.taxId),
    ]);
    return nfeProductionReadiness({
      productionEnabled: this.preconditions.productionEnabled(),
      accountReleasedAt: releasedAt,
      liveCompany: live,
      liveSettings,
      tests,
      uf: live?.addressState ?? current.addressState ?? '',
    });
  }
}
