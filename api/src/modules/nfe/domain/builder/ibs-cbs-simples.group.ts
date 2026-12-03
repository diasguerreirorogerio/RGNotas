import { Decimal } from '@/shared/types/money';
import type { NfeDraftItem, NfeIbsCbsSimples } from '../nfe-draft';
import { centsToString, toCents } from '../totals';
import type { BuildContext, XmlNode } from './context';

/**
 * IBS/CBS of the Simples Nacional without the regular regime (CRT 1), NT 2026.005 item 2.3:
 * `cAtivSN` on each item, the `IBSCBS` group with `gTribSN` and the `gTribSN` totals.
 * The NT table says "não informar gIBSCBS", but its footnote says to inform it when the CST requires it,
 * and CST 000 does (ind_gIBSCBS = 1): the SEFAZ-GO homologação answered 1022 ("Grupo gIBSCBS não
 * informado") without it. With zero rates it answered 1026 ("Alíquota do IBS da UF inválida"): the
 * rules UB18-10, UB37-10 and UB56-10 require the rates of the test phase in `gIBSCBS`, with no
 * exception for the Simples. So `gIBSCBS` carries the item base and those rates; the tax of the
 * Simples itself is the one in `gTribSN`, paid in the DAS.
 * The SEFAZ only checks these groups when they are present; in production no rule requires them yet
 * (UB12-10 is "implementação futura"), so the switch stays off in production for now.
 */
export const NFE_IBS_CBS_SIMPLES_IN_PRODUCTION = false;

/** Normal sale taxed in full: CST 000 with cClassTrib 000001 (tpRBSN 1, receita bruta interna). */
export const SIMPLES_IBS_CBS_CST = '000';
export const SIMPLES_IBS_CBS_CCLASSTRIB = '000001';

/** What this note uses: null while the company did not turn it on, the CRT is not 1 or it is production. */
export function ibsCbsSimplesOf(ctx: BuildContext): NfeIbsCbsSimples | null {
  const { issuer } = ctx.draft;
  if (!issuer.ibsCbsSimples || issuer.crt !== 1) return null;
  if (ctx.tpAmb === 1 && !NFE_IBS_CBS_SIMPLES_IN_PRODUCTION) return null;
  return issuer.ibsCbsSimples;
}

/** Value of the item that the Simples rates apply to: goods less discount plus freight, insurance and others. */
export function simplesBaseCents(item: NfeDraftItem): number {
  const a = item.amounts;
  return a.vProd - a.vDesc + a.vFrete + a.vSeg + a.vOutro;
}

const valueCents = (baseCents: number, rate: string): number =>
  toCents(new Decimal(baseCents).dividedBy(100).times(rate).dividedBy(100));

export interface SimplesItemValues {
  vIBSSN: number;
  vCBSSN: number;
}

/** `vIBSSN` and `vCBSSN` of the item, in cents, rounded half up. */
export function simplesItemValues(
  item: NfeDraftItem,
  config: NfeIbsCbsSimples,
): SimplesItemValues {
  const base = simplesBaseCents(item);
  return {
    vIBSSN: valueCents(base, config.pIBSSN),
    vCBSSN: valueCents(base, config.pCBSSN),
  };
}

const ZERO = '0.00';

export interface TestPhaseRates {
  pIBSUF: string;
  pIBSMun: string;
  pCBS: string;
}

/**
 * Rates the SEFAZ requires in `gIBSCBS` by year of `dhEmi` (UB18-10, UB37-10, UB56-10; arts. 343 to
 * 346 of LC 214/25). [verificar: docs/fiscal/fiscal-dates.json]
 */
export const GIBSCBS_RATES_BY_YEAR: Record<string, TestPhaseRates> = {
  '2026': { pIBSUF: '0.10', pIBSMun: '0.00', pCBS: '0.90' },
};

/**
 * IBS of 2027 and 2028: 0.05% for the UF and 0.05% for the municipality (UB18-10, UB37-10; art. 344 of
 * LC 214/25). The CBS of those years is the reference rate fixed by the Senate less 0.1 point (art.
 * 346), and no rule fixes it in the layout: it comes from the settings (`NFE_GIBSCBS_PCBS_2027`), see
 * `cbsRatesByYear` in the build context.
 */
export const GIBSCBS_IBS_RATES_BY_YEAR: Record<
  string,
  Omit<TestPhaseRates, 'pCBS'>
> = {
  '2027': { pIBSUF: '0.05', pIBSMun: '0.05' },
  '2028': { pIBSUF: '0.05', pIBSMun: '0.05' },
};

export class NfeIbsCbsRatesUnknownError extends Error {
  constructor(year: string) {
    super(`The IBS/CBS rates of ${year} for gIBSCBS are not known yet`);
    this.name = 'NfeIbsCbsRatesUnknownError';
  }
}

/** CBS of a year from the settings, as `"11.2"`. Only for years without a fixed rate. */
export type CbsRatesByYear = Readonly<Record<string, string>>;

/**
 * Rates of the year of `dhEmi` (its first 4 characters, civil time of the issuer): the fixed ones, or
 * the IBS of the year with the CBS from the settings. Without both, the note is refused.
 */
export function gIbsCbsRatesFor(
  dhEmi: string,
  cbsRatesByYear: CbsRatesByYear = {},
): TestPhaseRates {
  const year = dhEmi.slice(0, 4);
  const fixed = GIBSCBS_RATES_BY_YEAR[year];
  if (fixed) return fixed;
  const ibs = GIBSCBS_IBS_RATES_BY_YEAR[year];
  const cbs = cbsRatesByYear[year];
  if (!ibs || !cbs) throw new NfeIbsCbsRatesUnknownError(year);
  return { ...ibs, pCBS: new Decimal(cbs).toFixed(2) };
}

export interface GIbsCbsItemValues {
  vBC: number;
  vIBSUF: number;
  vIBSMun: number;
  vCBS: number;
}

/** Base and `gIBSCBS` values of the item, in cents, rounded half up. */
export function gIbsCbsItemValues(
  item: NfeDraftItem,
  rates: TestPhaseRates,
): GIbsCbsItemValues {
  const vBC = simplesBaseCents(item);
  return {
    vBC,
    vIBSUF: valueCents(vBC, rates.pIBSUF),
    vIBSMun: valueCents(vBC, rates.pIBSMun),
    vCBS: valueCents(vBC, rates.pCBS),
  };
}

/** `gIBSCBS` required by CST 000: the item base with the rates of the year. */
function gIbsCbsGroup(item: NfeDraftItem, rates: TestPhaseRates): XmlNode {
  const v = gIbsCbsItemValues(item, rates);
  return {
    vBC: centsToString(v.vBC),
    gIBSUF: { pIBSUF: rates.pIBSUF, vIBSUF: centsToString(v.vIBSUF) },
    gIBSMun: { pIBSMun: rates.pIBSMun, vIBSMun: centsToString(v.vIBSMun) },
    vIBS: centsToString(v.vIBSUF + v.vIBSMun),
    gCBS: { pCBS: rates.pCBS, vCBS: centsToString(v.vCBS) },
  };
}

/** `det/imposto/IBSCBS` of an item. */
export function simplesItemGroup(
  item: NfeDraftItem,
  config: NfeIbsCbsSimples,
  rates: TestPhaseRates,
): XmlNode {
  const values = simplesItemValues(item, config);
  return {
    CST: SIMPLES_IBS_CBS_CST,
    cClassTrib: SIMPLES_IBS_CBS_CCLASSTRIB,
    gIBSCBS: gIbsCbsGroup(item, rates),
    gTribSN: {
      gIBSSN: {
        pIBSSN: config.pIBSSN,
        vIBSSN: centsToString(values.vIBSSN),
      },
      gCBSSN: {
        pCBSSN: config.pCBSSN,
        vCBSSN: centsToString(values.vCBSSN),
      },
    },
  };
}

/**
 * `total/IBSCBSTot`: every value is the sum of the items: `vBCIBSCBS` (1076), IBS UF, IBS Municipal,
 * IBS and CBS (1080, 1084, 1085 and the CBS ones) and `gTribSN` (1275, 1277 and 1284).
 */
export function simplesTotalGroup(
  items: NfeDraftItem[],
  config: NfeIbsCbsSimples,
  rates: TestPhaseRates,
): XmlNode {
  const sum = { vBC: 0, vIBSUF: 0, vIBSMun: 0, vCBS: 0, vIBSSN: 0, vCBSSN: 0 };
  for (const item of items) {
    const sn = simplesItemValues(item, config);
    const g = gIbsCbsItemValues(item, rates);
    sum.vBC += g.vBC;
    sum.vIBSUF += g.vIBSUF;
    sum.vIBSMun += g.vIBSMun;
    sum.vCBS += g.vCBS;
    sum.vIBSSN += sn.vIBSSN;
    sum.vCBSSN += sn.vCBSSN;
  }
  const { vIBSSN, vCBSSN } = sum;
  return {
    vBCIBSCBS: centsToString(sum.vBC),
    gIBS: {
      gIBSUF: { vDif: ZERO, vDevTrib: ZERO, vIBSUF: centsToString(sum.vIBSUF) },
      gIBSMun: {
        vDif: ZERO,
        vDevTrib: ZERO,
        vIBSMun: centsToString(sum.vIBSMun),
      },
      vIBS: centsToString(sum.vIBSUF + sum.vIBSMun),
      vCredPres: ZERO,
      vCredPresCondSus: ZERO,
    },
    gCBS: {
      vDif: ZERO,
      vDevTrib: ZERO,
      vCBS: centsToString(sum.vCBS),
      vCredPres: ZERO,
      vCredPresCondSus: ZERO,
    },
    gTribSN: {
      vIBSSN: centsToString(vIBSSN),
      vCBSSN: centsToString(vCBSSN),
    },
  };
}
