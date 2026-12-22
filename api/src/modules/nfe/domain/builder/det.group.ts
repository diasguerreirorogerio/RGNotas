import { icmsStOfItem, type IcmsSt } from '../icms-st';
import { centsToString } from '../totals';
import type { NfeDraftItem, NfeIbsCbsSimples } from '../nfe-draft';
import type {
  NfeContributionNormal,
  NfeIcmsNormal,
  NfeNormalTaxes,
} from '../nfe-item';
import {
  ibsCbsSimplesOf,
  itemTotalCents,
  simplesGIbsCbsRates,
  simplesItemGroup,
  type TestPhaseRates,
} from './ibs-cbs-simples.group';
import {
  NFCE_HOMOLOGATION_ITEM_DESCRIPTION,
  type BuildContext,
  type XmlNode,
} from './context';
import { itemNetValue } from './net-value';

const NO_GTIN = 'SEM GTIN';

/** Price with 2 to 10 decimals (the layout's TDec_1110v): trailing zeros beyond 2 are dropped. */
export function unitPriceText(tenDecimals: string): string {
  const [whole, fraction = ''] = tenDecimals.split('.');
  return `${whole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`;
}

const positive = (cents: number): string | undefined =>
  cents > 0 ? centsToString(cents) : undefined;

function prod(
  item: NfeDraftItem,
  description: string,
  simples: NfeIbsCbsSimples | null,
  netValue: boolean,
): XmlNode {
  const price = unitPriceText(item.unitPrice);
  const gtin = item.gtin ?? NO_GTIN;
  // I11b/I11c (NT 2026.008): right after vProd, only with NFE_NET_VALUE=send.
  const net = netValue ? itemNetValue(item) : null;
  return {
    cProd: item.code,
    cEAN: gtin,
    xProd: description,
    NCM: item.ncm,
    CEST: item.cest ?? undefined,
    // The layout asks for the relevant-scale indicator whenever a CEST is sent.
    indEscala: item.cest ? 'S' : undefined,
    CFOP: item.cfop,
    uCom: item.unit,
    qCom: item.quantity,
    vUnCom: price,
    vProd: centsToString(item.amounts.vProd),
    vUnComLiq: net?.vUnComLiq,
    vProdLiq: net?.vProdLiq,
    cEANTrib: gtin,
    uTrib: item.unit,
    qTrib: item.quantity,
    vUnTrib: price,
    vFrete: positive(item.amounts.vFrete),
    vSeg: positive(item.amounts.vSeg),
    vDesc: positive(item.amounts.vDesc),
    vOutro: positive(item.amounts.vOutro),
    indTot: 1,
    cAtivSN: simples?.cAtivSN,
    // I80: lot and expiry of the product, after cAtivSN (up to 500).
    rastro: item.batches?.length
      ? item.batches.map((batch) => ({
          nLote: batch.number,
          qLote: batch.quantity,
          dFab: batch.manufacturedOn,
          dVal: batch.expiresOn,
          cAgreg: batch.aggregationCode ?? undefined,
        }))
      : undefined,
  };
}

/**
 * The ICMS of the Simples Nacional by CSOSN: 101 with the credit the engine calculated, 500 with the
 * informational data the customer sent, 102 and 400 plain (ICMSSN102).
 */
/** The ST groups in the order of the layout: modBCST to vICMSST (no FCP-ST). */
function stFields(st: IcmsSt): XmlNode {
  return {
    modBCST: st.modBCST,
    pMVAST: st.pMVAST,
    pRedBCST: st.pRedBCST,
    vBCST: st.vBCST,
    pICMSST: st.pICMSST,
    vICMSST: st.vICMSST,
  };
}

function icms(item: NfeDraftItem): XmlNode {
  const { origin, csosn } = item.tax;
  const { calc } = item;
  const st = icmsStOfItem(item);
  if (csosn === '201' && st)
    return {
      ICMSSN201: {
        orig: origin,
        CSOSN: csosn,
        ...stFields(st),
        pCredSN: calc?.pCredSN ?? undefined,
        vCredICMSSN: calc?.vCredICMSSN ?? undefined,
      },
    };
  if (csosn === '202' && st)
    return { ICMSSN202: { orig: origin, CSOSN: csosn, ...stFields(st) } };
  if (csosn === '101' && calc?.pCredSN != null && calc.vCredICMSSN != null)
    return {
      ICMSSN101: {
        orig: origin,
        CSOSN: csosn,
        pCredSN: calc.pCredSN,
        vCredICMSSN: calc.vCredICMSSN,
      },
    };
  if (csosn === '500')
    return {
      ICMSSN500: {
        orig: origin,
        CSOSN: csosn,
        vBCSTRet: calc?.icms500?.vBCSTRet,
        pST: calc?.icms500?.pST,
        vICMSSubstituto: calc?.icms500?.vICMSSubstituto,
        vICMSSTRet: calc?.icms500?.vICMSSTRet,
      },
    };
  return { ICMSSN102: { orig: origin, CSOSN: csosn } };
}

/** `modBC` 3: the base is the value of the operation. */
const MOD_BC_VALUE = 3;

/** Base, rate and value of the ICMS in the order of the layout (`pRedBC` between `modBC` and `vBC` in ICMS20). */
function icmsCharged(icms: NfeIcmsNormal): XmlNode {
  return {
    modBC: MOD_BC_VALUE,
    vBC: icms.vBC,
    pICMS: icms.pICMS,
    vICMS: icms.vICMS,
  };
}

/** ICMS of the regime normal (CRT 3) by CST, as the fiscal engine filled it. */
function icmsNormal(
  origin: number,
  icms: NfeIcmsNormal,
  st: IcmsSt | null,
): XmlNode {
  const head = { orig: origin, CST: icms.cst };
  switch (icms.cst) {
    case '00':
      return { ICMS00: { ...head, ...icmsCharged(icms) } };
    case '10':
      return {
        ICMS10: {
          ...head,
          ...icmsCharged(icms),
          ...(st ? stFields(st) : {}),
        },
      };
    case '20':
      return {
        ICMS20: {
          ...head,
          modBC: MOD_BC_VALUE,
          pRedBC: icms.pRedBC,
          vBC: icms.vBC,
          pICMS: icms.pICMS,
          vICMS: icms.vICMS,
        },
      };
    case '51':
      return { ICMS51: head };
    case '60':
      return {
        ICMS60: {
          ...head,
          vBCSTRet: icms.st?.vBCSTRet,
          pST: icms.st?.pST,
          vICMSSubstituto: icms.st?.vICMSSubstituto,
          vICMSSTRet: icms.st?.vICMSSTRet,
        },
      };
    case '90':
      return {
        ICMS90:
          icms.vBC === undefined
            ? head
            : {
                ...head,
                modBC: MOD_BC_VALUE,
                vBC: icms.vBC,
                pRedBC: icms.pRedBC,
                pICMS: icms.pICMS,
                vICMS: icms.vICMS,
              },
      };
    default:
      // 40, 41 and 50 share the group.
      return { ICMS40: head };
  }
}

/** PIS or COFINS of the regime normal: `PISAliq`, `PISNT` or `PISOutr` (and the COFINS ones). */
function contributionNormal(
  name: 'PIS' | 'COFINS',
  tax: NfeContributionNormal,
): XmlNode {
  if (tax.group === 'NT') return { [`${name}NT`]: { CST: tax.cst } };
  return {
    [`${name}${tax.group}`]: {
      CST: tax.cst,
      vBC: tax.vBC,
      [`p${name}`]: tax.rate,
      [`v${name}`]: tax.value,
    },
  };
}

/** Regime normal (CRT 3): ICMS by CST, PIS and COFINS by rate, and the approximate taxes. */
function impostoNormal(item: NfeDraftItem, normal: NfeNormalTaxes): XmlNode {
  const difal = item.calc?.difal;
  return {
    vTotTrib: item.calc?.vTotTrib ?? undefined,
    ICMS: icmsNormal(item.tax.origin, normal.icms, icmsStOfItem(item)),
    PIS: contributionNormal('PIS', normal.pis),
    COFINS: contributionNormal('COFINS', normal.cofins),
    // NA01: after COFINS, the DIFAL of an interstate sale to a final consumer who is not a contributor.
    ICMSUFDest: difal
      ? {
          vBCUFDest: difal.vBCUFDest,
          vBCFCPUFDest: difal.vBCFCPUFDest,
          pFCPUFDest: difal.pFCPUFDest,
          pICMSUFDest: difal.pICMSUFDest,
          pICMSInter: difal.pICMSInter,
          pICMSInterPart: difal.pICMSInterPart,
          vFCPUFDest: difal.vFCPUFDest,
          vICMSUFDest: difal.vICMSUFDest,
          vICMSUFRemet: difal.vICMSUFRemet,
        }
      : undefined,
  };
}

/**
 * Simples Nacional ICMS, zeroed PIS/COFINS "outras operações", the approximate taxes of the item and,
 * when the company turned it on, the IBS/CBS of the Simples Nacional.
 */
function imposto(
  item: NfeDraftItem,
  simples: NfeIbsCbsSimples | null,
  rates: TestPhaseRates | null,
): XmlNode {
  return {
    vTotTrib: item.calc?.vTotTrib ?? undefined,
    ICMS: icms(item),
    PIS: {
      PISOutr: {
        CST: item.tax.pisCst,
        vBC: '0.00',
        pPIS: '0.0000',
        vPIS: '0.00',
      },
    },
    COFINS: {
      COFINSOutr: {
        CST: item.tax.cofinsCst,
        vBC: '0.00',
        pCOFINS: '0.0000',
        vCOFINS: '0.00',
      },
    },
    IBSCBS: simples ? simplesItemGroup(item, simples, rates) : undefined,
  };
}

/**
 * `det[]`: one per item, numbered from 1. A NFC-e in homologation puts the fixed text in the first
 * item's `xProd`.
 */
export function detGroup(ctx: BuildContext): XmlNode[] {
  const fixedText = ctx.draft.model === 65 && ctx.tpAmb === 2;
  const simples = ibsCbsSimplesOf(ctx);
  const rates = simples ? simplesGIbsCbsRates(ctx) : null;
  return ctx.draft.items.map((item) => ({
    '@_nItem': String(item.nItem),
    prod: prod(
      item,
      fixedText && item.nItem === 1
        ? NFCE_HOMOLOGATION_ITEM_DESCRIPTION
        : item.description,
      simples,
      ctx.netValue,
    ),
    imposto: item.calc?.normal
      ? impostoNormal(item, item.calc.normal)
      : imposto(item, simples, rates),
    vItem: simples ? centsToString(itemTotalCents(item)) : undefined,
  }));
}
