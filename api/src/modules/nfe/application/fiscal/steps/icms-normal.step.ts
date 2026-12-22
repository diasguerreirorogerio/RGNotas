import {
  NFE_ITEM_ICMS_CST_VALUES,
  NFE_PIS_COFINS_ALIQ_CSTS as ALIQ_CSTS,
  NFE_PIS_COFINS_NT_CSTS as NT_CSTS,
  NFE_PIS_COFINS_OUTR_CSTS as OUTR_CSTS,
} from '@/modules/company/domain/nfe-settings';
import { Decimal } from '@/shared/types/money';
import { centsToString, toCents } from '../../../domain/totals';
import {
  withCalc,
  withIssue,
  type ProductFiscalContext,
  type ProductFiscalItem,
  type ProductFiscalStep,
} from '../../../domain/fiscal/product-fiscal';
import type {
  Icms500Info,
  NfeContributionNormal,
  NfeIcmsNormal,
} from '../../../domain/nfe-item';

const ICMS_60_REQUIRED = ['vBCSTRet', 'pST', 'vICMSSTRet'] as const;

type Outcome<T> =
  { value: T } | { issue: { field: string; message: string; code: string } };

const rate4 = (value: string): string => new Decimal(value).toFixed(4);

/** `cents` times `rate` percent, rounded to the cent. */
const percentOf = (cents: number, rate: string): number =>
  toCents(new Decimal(cents).dividedBy(100).times(rate).dividedBy(100));

/** Base with the ICMS: the value of the item, less the reduction (CST 20) when there is one. */
function icmsValues(
  baseCents: number,
  pICMS: string,
  pRedBC?: string,
): Required<Pick<NfeIcmsNormal, 'vBC' | 'pICMS' | 'vICMS'>> &
  Pick<NfeIcmsNormal, 'pRedBC'> {
  const base =
    pRedBC === undefined
      ? baseCents
      : toCents(
          new Decimal(baseCents)
            .dividedBy(100)
            .times(new Decimal(100).minus(pRedBC))
            .dividedBy(100),
        );
  return {
    vBC: centsToString(base),
    ...(pRedBC !== undefined && { pRedBC: rate4(pRedBC) }),
    pICMS: rate4(pICMS),
    vICMS: centsToString(percentOf(base, pICMS)),
  };
}

function icmsOf(
  item: ProductFiscalItem,
  index: number,
  companyRate: string | null,
): Outcome<NfeIcmsNormal> {
  const cst = item.cst ?? '00';
  const field = `items[${index}].tax`;
  const pICMS = item.overrides.pICMS ?? companyRate ?? undefined;
  const pRedBC = item.overrides.pRedBC;
  switch (cst) {
    // CST 10: the ICMS of the operation like 00; the ICMS-ST on top is worked out with the draft.
    case '00':
    case '10':
    case '20': {
      if (pICMS === undefined)
        return {
          issue: {
            field: `${field}.pICMS`,
            code: 'ICMS_RATE_REQUIRED',
            message: `CST ${cst} needs the ICMS rate (pICMS): set it in the NF-e settings of the company or send it in the item`,
          },
        };
      if (cst === '20' && pRedBC === undefined)
        return {
          issue: {
            field: `${field}.pRedBC`,
            code: 'ICMS_REDUCTION_REQUIRED',
            message:
              'CST 20 needs the reduction of the base (pRedBC) in the item',
          },
        };
      return {
        value: {
          cst,
          ...icmsValues(
            item.baseCents,
            pICMS,
            cst === '20' ? pRedBC : undefined,
          ),
        },
      };
    }
    case '40':
    case '41':
    case '50':
    case '51':
      // CST 51 (deferral) goes with origin and CST only; the deferred values wait for the accountant.
      return { value: { cst } };
    case '60': {
      const sent = item.overrides.icms500;
      if (!sent) return { value: { cst } };
      const missing = ICMS_60_REQUIRED.filter((key) => sent[key] === undefined);
      if (missing.length === ICMS_60_REQUIRED.length) return { value: { cst } };
      if (missing.length > 0)
        return {
          issue: {
            field: `${field}.${missing[0]}`,
            code: 'ICMS_60_INCOMPLETE',
            message: `CST 60: send vBCSTRet, pST and vICMSSTRet together (missing ${missing.join(', ')})`,
          },
        };
      return { value: { cst, st: sent as Icms500Info } };
    }
    case '90':
      // Other situations: the values only go when the item or the company has a rate.
      return {
        value:
          pICMS === undefined
            ? { cst }
            : { cst, ...icmsValues(item.baseCents, pICMS, pRedBC) },
      };
    default:
      return {
        issue: {
          field: `${field}.cst`,
          code: 'ICMS_CST_NOT_SUPPORTED',
          message: `Only the ICMS CST ${NFE_ITEM_ICMS_CST_VALUES.join(', ')} are supported`,
        },
      };
  }
}

function contributionOf(
  name: 'PIS' | 'COFINS',
  cst: string,
  baseCents: number,
  rates: { item?: string; company: string | null },
  field: string,
): Outcome<NfeContributionNormal> {
  if (ALIQ_CSTS.includes(cst)) {
    const rate = rates.item ?? rates.company ?? undefined;
    if (rate === undefined)
      return {
        issue: {
          field: `${field}.p${name}`,
          code: `${name}_RATE_REQUIRED`,
          message: `${name} CST ${cst} needs the rate (p${name}): set it in the NF-e settings of the company or send it in the item`,
        },
      };
    return {
      value: {
        cst,
        group: 'Aliq',
        vBC: centsToString(baseCents),
        rate: rate4(rate),
        value: centsToString(percentOf(baseCents, rate)),
      },
    };
  }
  if (NT_CSTS.includes(cst)) return { value: { cst, group: 'NT' } };
  // Other operations are charged only by a rate sent in the item, never by the company one.
  const rate = rates.item;
  if (OUTR_CSTS.includes(cst))
    return {
      value:
        rate === undefined
          ? { cst, group: 'Outr', vBC: '0.00', rate: '0.0000', value: '0.00' }
          : {
              cst,
              group: 'Outr',
              vBC: centsToString(baseCents),
              rate: rate4(rate),
              value: centsToString(percentOf(baseCents, rate)),
            },
    };
  return {
    issue: {
      field: `${field}.${name.toLowerCase()}Cst`,
      code: `${name}_CST_NOT_SUPPORTED`,
      message: `${name} CST ${cst} is not supported (CST 03, by quantity, is not done)`,
    },
  };
}

/**
 * Taxes of the regime normal (CRT 3, Lucro Presumido or Real), item by item:
 * - ICMS by CST: 00 (base, rate and value), 20 (the same over the reduced base), 40, 41 and 50
 *   (nothing to fill), 51 (origin and CST only), 60 (the ST withheld before, informational) and 90
 *   (values only with a rate). The rate is the one of the item or else the one of the company.
 * - PIS and COFINS by CST: 01 and 02 by rate over the value of the item (`Aliq`), 04 to 09 not taxed
 *   (`NT`), the rest as other operations (`Outr`, zeroed unless the item sends a rate).
 * A missing rate refuses the note; it is never invented.
 */
export class IcmsNormalStep implements ProductFiscalStep {
  readonly name = 'icms-normal';

  run(initial: ProductFiscalContext): Promise<ProductFiscalContext> {
    return Promise.resolve(this.apply(initial));
  }

  private apply(initial: ProductFiscalContext): ProductFiscalContext {
    let context = initial;
    const company = initial.companyNormal ?? null;
    for (const [index, item] of initial.items.entries()) {
      const field = `items[${index}].tax`;
      const icms = icmsOf(item, index, company?.pICMS ?? null);
      const pis = contributionOf(
        'PIS',
        item.pisCst ?? '01',
        item.baseCents,
        { item: item.overrides.pPIS, company: company?.pPIS ?? null },
        field,
      );
      const cofins = contributionOf(
        'COFINS',
        item.cofinsCst ?? '01',
        item.baseCents,
        { item: item.overrides.pCOFINS, company: company?.pCOFINS ?? null },
        field,
      );
      const failed = [icms, pis, cofins].find((outcome) => 'issue' in outcome);
      if (failed && 'issue' in failed) {
        context = withIssue(context, failed.issue);
        continue;
      }
      if ('value' in icms && 'value' in pis && 'value' in cofins)
        context = withCalc(context, index, {
          normal: { icms: icms.value, pis: pis.value, cofins: cofins.value },
        });
    }
    return context;
  }
}
