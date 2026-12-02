import { Decimal } from '@/shared/types/money';
import type { NfeDraftItem, NfeIbsCbsSimples } from '../nfe-draft';
import { centsToString, toCents } from '../totals';
import type { BuildContext, XmlNode } from './context';

/**
 * IBS/CBS of the Simples Nacional without the regular regime (CRT 1), NT 2026.005 item 2.3:
 * `cAtivSN` on each item, the `IBSCBS` group with `gTribSN` and the `gTribSN` totals.
 * The NT table says "não informar gIBSCBS", but its footnote says to inform it when the CST requires it,
 * and CST 000 does (ind_gIBSCBS = 1): the SEFAZ-GO homologação answered 1022 ("Grupo gIBSCBS não
 * informado") without it. So `gIBSCBS` goes with the base and zero rates (the tax of the Simples is
 * the one in `gTribSN`, paid in the DAS), like the CRT 2 row of the same table ("alíquota zerada").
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

/** `gIBSCBS` required by CST 000: the item base with zero IBS and CBS rates. */
function zeroRatedGroup(item: NfeDraftItem): XmlNode {
  return {
    vBC: centsToString(simplesBaseCents(item)),
    gIBSUF: { pIBSUF: ZERO, vIBSUF: ZERO },
    gIBSMun: { pIBSMun: ZERO, vIBSMun: ZERO },
    vIBS: ZERO,
    gCBS: { pCBS: ZERO, vCBS: ZERO },
  };
}

/** `det/imposto/IBSCBS` of an item. */
export function simplesItemGroup(
  item: NfeDraftItem,
  config: NfeIbsCbsSimples,
): XmlNode {
  const values = simplesItemValues(item, config);
  return {
    CST: SIMPLES_IBS_CBS_CST,
    cClassTrib: SIMPLES_IBS_CBS_CCLASSTRIB,
    gIBSCBS: zeroRatedGroup(item),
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
 * `total/IBSCBSTot`: `vBCIBSCBS` is the sum of the item bases (rejection 1076), the IBS and CBS
 * totals are zero like the items, and `gTribSN` is the sum of the items (rejections 1275, 1277
 * and 1284).
 */
export function simplesTotalGroup(
  items: NfeDraftItem[],
  config: NfeIbsCbsSimples,
): XmlNode {
  let vBC = 0;
  let vIBSSN = 0;
  let vCBSSN = 0;
  for (const item of items) {
    const values = simplesItemValues(item, config);
    vBC += simplesBaseCents(item);
    vIBSSN += values.vIBSSN;
    vCBSSN += values.vCBSSN;
  }
  return {
    vBCIBSCBS: centsToString(vBC),
    gIBS: {
      gIBSUF: { vDif: ZERO, vDevTrib: ZERO, vIBSUF: ZERO },
      gIBSMun: { vDif: ZERO, vDevTrib: ZERO, vIBSMun: ZERO },
      vIBS: ZERO,
      vCredPres: ZERO,
      vCredPresCondSus: ZERO,
    },
    gCBS: {
      vDif: ZERO,
      vDevTrib: ZERO,
      vCBS: ZERO,
      vCredPres: ZERO,
      vCredPresCondSus: ZERO,
    },
    gTribSN: {
      vIBSSN: centsToString(vIBSSN),
      vCBSSN: centsToString(vCBSSN),
    },
  };
}
