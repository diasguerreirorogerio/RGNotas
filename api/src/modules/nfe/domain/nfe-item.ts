import type { NfeItemBatch } from './item-batch';
import type { Difal } from './difal';
import type { IcmsSt } from './icms-st';
/**
 * Tax groups of one item: ICMSSN (CSOSN 102, 101, 400 or 500) and PISOutr/COFINSOutr (CST) in the
 * Simples Nacional; in the regime normal (CRT 3) the ICMS goes by `cst` and the CSOSN is not used.
 */
export interface NfeItemTax {
  origin: number;
  csosn: string;
  pisCst: string;
  cofinsCst: string;
  /** CST of the ICMS (00, 20, 40, 41, 50, 51, 60 or 90): only on a note of the regime normal (CRT 3). */
  cst?: string | null;
}

/** Approximate taxes of the item (Lei 12.741/2012), from the IBPT table. Money as 2-place strings. */
export interface ApproximateTaxes {
  federal: string;
  state: string;
  municipal: string;
  total: string;
  /** `total` over the value of the item, 2 places. */
  percent: string;
  source: 'IBPT';
  /** Version of the IBPT table the rates came from. */
  version: string;
  /** Last day (`YYYY-MM-DD`) the table is valid. */
  validTo: string;
}

/** CSOSN 500 (ICMS charged before by substitution): informational, only what the customer sent. */
export interface Icms500Info {
  vBCSTRet: string;
  pST: string;
  vICMSSubstituto?: string;
  vICMSSTRet: string;
}

/** ICMS of the regime normal (CRT 3) of one item: money as 2-place text, rates as 4-place text. */
export interface NfeIcmsNormal {
  cst: string;
  /** Base, reduction, rate and value: only where the CST carries them (00, 20; 90 with a rate). */
  vBC?: string;
  pRedBC?: string;
  pICMS?: string;
  vICMS?: string;
  /** CST 60, informational: the ICMS-ST withheld before, only what the customer sent. */
  st?: Icms500Info;
}

/** PIS or COFINS of the regime normal: `Aliq` (CST 01, 02), `NT` (04 to 09) or `Outr` (the rest). */
export interface NfeContributionNormal {
  cst: string;
  group: 'Aliq' | 'NT' | 'Outr';
  /** Base, rate (4 places) and value; absent in `NT`. */
  vBC?: string;
  rate?: string;
  value?: string;
}

/** The taxes of the regime normal (CRT 3) of one item, filled by the fiscal engine. */
export interface NfeNormalTaxes {
  icms: NfeIcmsNormal;
  pis: NfeContributionNormal;
  cofins: NfeContributionNormal;
}

/**
 * What the fiscal engine filled for one item (and what the customer sent over it). Stored with the
 * item, so every later attempt builds exactly the same XML.
 */
export interface NfeItemCalc {
  approximateTaxes: ApproximateTaxes | null;
  /** `vTotTrib` of the item: the customer's value, or the IBPT total. Null when neither exists. */
  vTotTrib: string | null;
  /** CSOSN 101 only: the rate of the credit (4 places) and its value (2 places). */
  pCredSN: string | null;
  vCredICMSSN: string | null;
  icms500: Icms500Info | null;
  /** Regime normal (CRT 3) only: ICMS by CST and PIS/COFINS by rate. Absent on a Simples note. */
  normal?: NfeNormalTaxes | null;
  /** CSOSN 201/202 or CST 10: the ICMS-ST charged by the issuer. Absent before this existed. */
  icmsSt?: IcmsSt | null;
  /** CRT 3, interstate sale to a final consumer who is not a contributor: the DIFAL (`ICMSUFDest`). */
  difal?: Difal | null;
}

/**
 * One stored item. Decimals are strings exactly as the database returns them, so they never go
 * through a float; `total` is `vProd` of the item, already rounded to 2 places.
 */
export interface NfeItem {
  nItem: number;
  code: string;
  gtin: string | null;
  description: string;
  ncm: string;
  cest: string | null;
  cfop: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  total: string;
  discount: string;
  freight: string;
  insurance: string;
  other: string;
  tax: NfeItemTax;
  ibsCbs: Record<string, unknown> | null;
  /** Null on a note stored before the fiscal engine. */
  calc: NfeItemCalc | null;
  /** Lot and expiry (`rastro`); left out on a note without them. */
  batches?: NfeItemBatch[];
}
