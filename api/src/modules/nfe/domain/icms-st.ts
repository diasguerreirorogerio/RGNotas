import { Decimal } from '@/shared/types/money';
import type { NfeDraftItem } from './nfe-draft';
import type { NfeItemAmounts } from './totals';
import { centsToString, toCents } from './totals';

/**
 * ICMS-ST charged by the issuer (substituto tributário), by MVA (`modBCST` 4):
 * - CSOSN 201 (Simples, with credit) and 202 (Simples, without credit);
 * - CST 10 of the regime normal (CRT 3).
 *
 * vBCST = value of the operation (goods + freight + insurance + other - discount) x (1 + pMVAST)
 *         x (1 - pRedBCST);
 * vICMSST = vBCST x pICMSST - the ICMS of the operation itself (that value x pICMS), never below zero.
 *
 * `pMVAST` comes as the customer informs it: the MVA of the protocol or convênio, already adjusted
 * when the sale is interstate. FCP-ST is not calculated. NF-e only: the NFC-e does not carry ST
 * charged by the issuer.
 */
export const ICMS_ST_CSOSNS = ['201', '202'] as const;
export const ICMS_ST_CST = '10';
/** `modBCST` 4: margem de valor agregado (%). */
export const MOD_BC_ST_MVA = 4;

export interface IcmsStRates {
  /** Percent, 4 places as text. */
  pMVAST: string;
  pICMSST: string;
  /** Rate of the operation itself (the one that would apply without ST). */
  pICMS: string;
  pRedBCST?: string;
}

/** What the item carries: the base and value of the ST and the ICMS of the operation it discounts. */
export interface IcmsSt extends IcmsStRates {
  modBCST: 4;
  /** Base of the operation itself (2 places). */
  vBC: string;
  /** ICMS of the operation itself (2 places): what is taken out of the ST. */
  vICMS: string;
  vBCST: string;
  vICMSST: string;
}

export const chargesIcmsSt = (tax: {
  csosn: string;
  cst?: string | null;
}): boolean =>
  (ICMS_ST_CSOSNS as readonly string[]).includes(tax.csosn) ||
  tax.cst === ICMS_ST_CST;

const rate4 = (value: number | string): string => new Decimal(value).toFixed(4);
const percentOf = (cents: number, rate: string): number =>
  toCents(new Decimal(cents).dividedBy(100).times(rate).dividedBy(100));

export function operationCents(amounts: NfeItemAmounts): number {
  return (
    amounts.vProd +
    amounts.vFrete +
    amounts.vSeg +
    amounts.vOutro -
    amounts.vDesc
  );
}

export function computeIcmsSt(
  amounts: NfeItemAmounts,
  rates: {
    pMVAST: number | string;
    pICMSST: number | string;
    pICMS: number | string;
    pRedBCST?: number | string;
  },
): IcmsSt {
  const base = operationCents(amounts);
  const pMVAST = rate4(rates.pMVAST);
  const pICMSST = rate4(rates.pICMSST);
  const pICMS = rate4(rates.pICMS);
  const pRedBCST =
    rates.pRedBCST === undefined ? undefined : rate4(rates.pRedBCST);
  const stBase = toCents(
    new Decimal(base)
      .dividedBy(100)
      .times(new Decimal(100).plus(pMVAST).dividedBy(100))
      .times(new Decimal(100).minus(pRedBCST ?? 0).dividedBy(100)),
  );
  const own = percentOf(base, pICMS);
  const st = Math.max(0, percentOf(stBase, pICMSST) - own);
  return {
    modBCST: MOD_BC_ST_MVA,
    pMVAST,
    ...(pRedBCST !== undefined && { pRedBCST }),
    pICMSST,
    pICMS,
    vBC: centsToString(base),
    vICMS: centsToString(own),
    vBCST: centsToString(stBase),
    vICMSST: centsToString(st),
  };
}

/** The ICMS-ST of an item: stored in `calc`, or just worked out with the draft. */
export const icmsStOfItem = (
  item: Pick<NfeDraftItem, 'calc' | 'icmsSt'>,
): IcmsSt | null => item.calc?.icmsSt ?? item.icmsSt ?? null;
