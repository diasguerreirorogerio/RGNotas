import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { AccountAuditRecorder } from '@/modules/account-audit/domain/account-audit';
import { CompanyNfeSettingsService } from '@/modules/company/application/company-nfe-settings.service';
import { CompanyService } from '@/modules/company/application/company.service';
import { recordSafely } from '@/shared/audit/record-safely';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import { formatTaxId } from '@/modules/invoice/infra/danfse/danfse-format';
import { TypeormNfeNumbering } from '../infra/typeorm-nfe-numbering';

export type NfeModel = 55 | 65;

export interface NfeSequenceView {
  model: NfeModel;
  /** `nfe` (model 55) or `nfce` (model 65). */
  type: 'nfe' | 'nfce';
  series: number;
  /** The last number used in this series: emitted, reserved by an attempt or inutilized (0 = none). */
  lastNumber: number;
  /** The number the next note of this series takes. */
  nextNumber: number;
  /** True for the default series of the model in the NF-e settings. */
  isDefault: boolean;
}

const typeOf = (model: NfeModel): 'nfe' | 'nfce' =>
  model === 55 ? 'nfe' : 'nfce';

/**
 * The NF-e and NFC-e numbering per series. The "next number" can only move forward: a value that
 * would reuse a number already emitted, reserved or inutilized is refused, so the SEFAZ never sees a
 * repeated number (rejection 539) because of a manual change.
 */
@Injectable()
export class NfeSequenceService {
  constructor(
    private readonly companies: CompanyService,
    private readonly settings: CompanyNfeSettingsService,
    private readonly numbering: TypeormNfeNumbering,
    private readonly audit: AccountAuditRecorder,
  ) {}

  /** Every series with a counter plus the default series of each model (next number 1 when unused). */
  async list(
    companyId: string,
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<NfeSequenceView[]> {
    await this.companies.findById(companyId, tenantId, environment);
    const settings = await this.settings.get(companyId, tenantId, environment);
    const defaults: Record<NfeModel, number> = {
      55: settings.defaultSeries,
      65: settings.nfceDefaultSeries,
    };
    const rows = await this.numbering.listForCompany(tenantId, companyId);
    const views = new Map<string, NfeSequenceView>();
    const add = (model: NfeModel, series: number, lastNumber: number) =>
      views.set(`${model}:${series}`, {
        model,
        type: typeOf(model),
        series,
        lastNumber,
        nextNumber: lastNumber + 1,
        isDefault: defaults[model] === series,
      });
    for (const model of [55, 65] as const) add(model, defaults[model], 0);
    for (const row of rows) add(row.model, row.series, row.lastNumber);
    return [...views.values()].sort(
      (a, b) => a.model - b.model || a.series - b.series,
    );
  }

  async setNext(
    companyId: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    input: { model: NfeModel; series: number; nextNumber: number },
  ): Promise<NfeSequenceView> {
    const company = await this.companies.findById(
      companyId,
      tenantId,
      environment,
    );
    const result = await this.numbering.setNext(
      {
        tenantId,
        companyId,
        environment,
        model: input.model,
        series: input.series,
      },
      input.nextNumber,
    );
    if (!result.applied)
      throw new UnprocessableEntityException({
        code: 'NFE_NUMBER_BELOW_CURRENT',
        message: `Number ${input.nextNumber} was already used in series ${input.series}: the next number must be at least ${result.currentLast + 1}`,
        details: [
          {
            field: 'nextNumber',
            code: 'NFE_NUMBER_BELOW_CURRENT',
            message: `The next number must be at least ${result.currentLast + 1}`,
            minimum: result.currentLast + 1,
          },
        ],
      });
    const lastNumber = input.nextNumber - 1;
    if (lastNumber !== result.previousLast)
      await recordSafely(this.audit, {
        tenantId,
        environment,
        action: 'company.updated',
        target: {
          type: 'company',
          id: company.id,
          label: formatTaxId(company.taxId),
        },
        metadata: {
          fields: 'nfeNextNumber',
          model: input.model,
          series: input.series,
          fromNextNumber: result.previousLast + 1,
          toNextNumber: input.nextNumber,
        },
      });
    const views = await this.list(companyId, tenantId, environment);
    return (
      views.find(
        (v) => v.model === input.model && v.series === input.series,
      ) ?? {
        model: input.model,
        type: typeOf(input.model),
        series: input.series,
        lastNumber,
        nextNumber: input.nextNumber,
        isDefault: false,
      }
    );
  }
}
