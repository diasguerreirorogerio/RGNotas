import { Injectable } from '@nestjs/common';
import { dhEmiFor } from '@/infra/external/nfe/sefaz/uf';
import type { Uf } from '@/modules/fiscal-core/domain/ports/authority.port';
import { Decimal } from '@/shared/types/money';
import { ibsCbsRequired } from '../../domain/builder/ibs-cbs.group';
import { IIbptTable } from '../../domain/fiscal/ibpt.port';
import {
  initialProductContext,
  ProductFiscalPipeline,
  type CompanyNormalRates,
  type ItemOverrides,
  type ProductFiscalContext,
  type ProductFiscalItem,
  type ProductFiscalWarning,
} from '../../domain/fiscal/product-fiscal';
import type { NfeDraft } from '../../domain/nfe-draft';
import type { NfeItemInput, NfeItemTaxInput } from '../../domain/nfe-input';
import { centsToString, toCents } from '../../domain/totals';
import { nfeValidationFailed } from '../nfe-errors';
import { CompanySimplesProfileStep } from './steps/company-simples-profile.step';
import { IbptApproximateTaxesStep } from './steps/ibpt-approximate-taxes.step';
import { IbsCbsStep } from './steps/ibs-cbs.step';
import { DifalStep } from './steps/difal.step';
import { IcmsNormalStep } from './steps/icms-normal.step';
import { IcmsSnStep } from './steps/icms-sn.step';
import { ProductTotalsStep } from './steps/product-totals.step';

/** CRT 3 NF-e to another state, for a final consumer who is not an ICMS contributor (`indIEDest` 9). */
export function difalRequiredFor(draft: NfeDraft): boolean {
  return (
    draft.model === 55 &&
    draft.idDest === 2 &&
    draft.indFinal === 1 &&
    draft.recipient?.indIeDest === 9
  );
}

/** What the customer sent over one item and the engine must respect. */
export function overridesOf(
  item: Pick<NfeItemInput, 'vTotTrib'> & { tax?: NfeItemTaxInput },
): ItemOverrides {
  const tax = item.tax;
  const money = (value: number): string => centsToString(toCents(value));
  const overrides: ItemOverrides = {};
  if (item.vTotTrib !== undefined) overrides.vTotTrib = toCents(item.vTotTrib);
  if (tax?.pCredSN !== undefined)
    overrides.pCredSN = new Decimal(tax.pCredSN).toFixed(4);
  if (tax?.vCredICMSSN !== undefined)
    overrides.vCredICMSSN = toCents(tax.vCredICMSSN);
  const icms500 = {
    ...(tax?.vBCSTRet !== undefined && { vBCSTRet: money(tax.vBCSTRet) }),
    ...(tax?.pST !== undefined && { pST: new Decimal(tax.pST).toFixed(4) }),
    ...(tax?.vICMSSubstituto !== undefined && {
      vICMSSubstituto: money(tax.vICMSSubstituto),
    }),
    ...(tax?.vICMSSTRet !== undefined && { vICMSSTRet: money(tax.vICMSSTRet) }),
  };
  if (Object.keys(icms500).length > 0) overrides.icms500 = icms500;
  if (tax?.difalBase !== undefined) overrides.difalBase = tax.difalBase;
  for (const key of [
    'pICMS',
    'pRedBC',
    'pPIS',
    'pCOFINS',
    'pICMSUFDest',
    'pFCPUFDest',
  ] as const) {
    const value = tax?.[key];
    if (value !== undefined) overrides[key] = new Decimal(value).toFixed(4);
  }
  return overrides;
}

/** Value of the operation of an item, in cents: goods + freight + insurance + other - discount. */
export const baseCentsOf = (amounts: {
  vProd: number;
  vFrete: number;
  vSeg: number;
  vOutro: number;
  vDesc: number;
}): number =>
  amounts.vProd +
  amounts.vFrete +
  amounts.vSeg +
  amounts.vOutro -
  amounts.vDesc;

export interface ProductFiscalParams {
  uf: Uf;
  crt: number | null;
  /** Credit rate of the company, percent as text. */
  companyPCredSN: string | null;
  /** Regime normal (CRT 3): the rates of the company. */
  companyNormal?: CompanyNormalRates | null;
  /** The DIFAL is due (CRT 3 NF-e, interstate, final consumer who is not a contributor). */
  difalRequired?: boolean;
  items: ProductFiscalItem[];
  now?: Date;
}

/** The settings `enrich` reads: the Simples credit rate and, for CRT 3, the rates of the regime normal. */
export interface ProductFiscalSettings {
  pCredSN: string | null;
  pICMS?: string | null;
  pPIS?: string | null;
  pCOFINS?: string | null;
}

/**
 * The product fiscal engine. Simples Nacional: company profile, IBPT approximate taxes, ICMS SN
 * (CSOSN 101 credit and 500), IBS/CBS and the totals, in this order. The same run serves the
 * preview (`POST /v1/invoices/calculate`) and the preparation of every NF-e and NFC-e. Regime normal
 * (CRT 3, NF-e only): IBPT, ICMS by CST and PIS/COFINS by rate (`IcmsNormalStep`), IBS/CBS, totals.
 */
@Injectable()
export class ProductFiscalService {
  private readonly pipeline: ProductFiscalPipeline;
  /** Regime normal (CRT 3): the ICMS by CST and the PIS/COFINS by rate instead of the Simples steps. */
  private readonly normalPipeline: ProductFiscalPipeline;

  constructor(table: IIbptTable) {
    this.pipeline = new ProductFiscalPipeline([
      new CompanySimplesProfileStep(),
      new IbptApproximateTaxesStep(table),
      new IcmsSnStep(),
      new IbsCbsStep(),
      new ProductTotalsStep(),
    ]);
    this.normalPipeline = new ProductFiscalPipeline([
      new IbptApproximateTaxesStep(table),
      new IcmsNormalStep(),
      new DifalStep(),
      new IbsCbsStep(),
      new ProductTotalsStep(),
    ]);
  }

  /** The Simples engine (CRT 1 and 4): the preview of `POST /v1/invoices/calculate` uses only this one. */
  run(params: ProductFiscalParams): Promise<ProductFiscalContext> {
    return this.execute(this.pipeline, params);
  }

  /** The engine of the regime normal (CRT 3). */
  runNormal(params: ProductFiscalParams): Promise<ProductFiscalContext> {
    return this.execute(this.normalPipeline, params);
  }

  private execute(
    pipeline: ProductFiscalPipeline,
    params: ProductFiscalParams,
  ): Promise<ProductFiscalContext> {
    const dhEmi = dhEmiFor(params.uf, params.now ?? new Date());
    return pipeline.execute(
      initialProductContext({
        uf: params.uf,
        crt: params.crt,
        issueDate: dhEmi.slice(0, 10),
        ibsCbsRequired: ibsCbsRequired(dhEmi),
        companyPCredSN: params.companyPCredSN,
        companyNormal: params.companyNormal ?? null,
        difalRequired: params.difalRequired ?? false,
        items: params.items,
      }),
    );
  }

  /**
   * The draft with the fiscal fields of every item filled (what the XML and the stored note carry).
   * What the customer sent in `inputs` wins; a problem (CSOSN 101 without a rate) is a 422.
   */
  async enrich(
    draft: NfeDraft,
    inputs: readonly Pick<NfeItemInput, 'vTotTrib' | 'tax'>[],
    settings: ProductFiscalSettings,
  ): Promise<{ draft: NfeDraft; warnings: ProductFiscalWarning[] }> {
    const normal = draft.issuer.crt === 3;
    const params: ProductFiscalParams = {
      uf: draft.issuer.uf as Uf,
      crt: draft.issuer.crt,
      companyPCredSN: settings.pCredSN,
      companyNormal: normal
        ? {
            pICMS: settings.pICMS ?? null,
            pPIS: settings.pPIS ?? null,
            pCOFINS: settings.pCOFINS ?? null,
          }
        : null,
      difalRequired: normal && difalRequiredFor(draft),
      items: draft.items.map((item, index) => ({
        nItem: item.nItem,
        ncm: item.ncm,
        origin: item.tax.origin,
        csosn: item.tax.csosn,
        ...(normal && {
          cst: item.tax.cst ?? null,
          pisCst: item.tax.pisCst,
          cofinsCst: item.tax.cofinsCst,
        }),
        baseCents: baseCentsOf(item.amounts),
        overrides: overridesOf(inputs[index] ?? {}),
      })),
    };
    const result = await (normal ? this.runNormal(params) : this.run(params));
    if (result.issues.length > 0) throw nfeValidationFailed([...result.issues]);
    return {
      draft: {
        ...draft,
        items: draft.items.map((item, index) => ({
          ...item,
          // The ST is worked out with the draft (its vNF includes it); the calc is what is stored.
          calc: item.icmsSt
            ? { ...result.calc[index], icmsSt: item.icmsSt }
            : result.calc[index],
        })),
      },
      warnings: [...result.warnings],
    };
  }
}
