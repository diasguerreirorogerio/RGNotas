import { Injectable } from '@nestjs/common';
import { CompanyFiscalProfileService } from '@/modules/company/application/company-fiscal-profile.service';
import { CompanyService } from '@/modules/company/application/company.service';
import { CANCEL_EVENT_TYPES } from '@/modules/portal-sync/application/portal-event';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import { currentYear, toCents } from '../domain/mei-limit';
import {
  buildMeiReport,
  MeiReportRepository,
  type MeiReport,
} from '../domain/mei-report';

export interface MeiReportView extends MeiReport {
  company: { id: string; legalName: string; taxId: string };
  /** Whether the current fiscal profile of the company is MEI (the report is for a MEI). */
  isMei: boolean;
  /** Only notes issued in production count: a test company always shows zero with a note. */
  live: boolean;
}

/**
 * The monthly report of gross revenue of a MEI, for the twelve months of a year: the notes RGNotas
 * issued (and the NFS-e the national portal shows), by activity, plus what the MEI sold without a
 * note, which only the MEI knows and types month by month.
 */
@Injectable()
export class MeiReportService {
  constructor(
    private readonly repository: MeiReportRepository,
    private readonly companies: CompanyService,
    private readonly profiles: CompanyFiscalProfileService,
  ) {}

  async report(
    tenantId: string,
    environment: ExecutionEnvironment,
    companyId: string,
    year: number = currentYear(),
  ): Promise<MeiReportView> {
    // Throws not found when the company is not of the workspace and environment.
    const company = await this.companies.findById(
      companyId,
      tenantId,
      environment,
    );
    const [isMei, live, withNote, withoutNote] = await Promise.all([
      this.profiles
        .current(companyId, tenantId)
        .then((p) => p?.taxRegime === 'MEI'),
      this.repository.companyIsLive(tenantId, companyId),
      this.repository.withNote(tenantId, companyId, year, CANCEL_EVENT_TYPES),
      this.repository.withoutNote(tenantId, companyId, year),
    ]);
    return {
      ...buildMeiReport(year, withNote, withoutNote),
      company: {
        id: company.id,
        legalName: company.legalName,
        taxId: company.taxId,
      },
      isMei,
      live,
    };
  }

  /** Saves what was sold without a note in a month (reais; zero clears) and returns the new report. */
  async setWithoutNote(
    tenantId: string,
    environment: ExecutionEnvironment,
    companyId: string,
    year: number,
    month: number,
    reais: { commerce: number; industry: number; services: number },
  ): Promise<MeiReportView> {
    await this.companies.findById(companyId, tenantId, environment);
    await this.repository.setWithoutNote(tenantId, companyId, year, month, {
      commerce: toCents(reais.commerce),
      industry: toCents(reais.industry),
      services: toCents(reais.services),
    });
    return this.report(tenantId, environment, companyId, year);
  }
}
