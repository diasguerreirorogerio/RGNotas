import type { RegistrationCheck } from './nfe-registration';

/** 1 = Simples Nacional, 3 = regime normal (Lucro Presumido or Real), 4 = Simples Nacional MEI. */
export type Crt = 1 | 3 | 4;
/** 102 and 400: no credit. 101: with credit (needs `pCredSN`). 500: ICMS charged before by substitution. */
export type NfeCsosn = '102' | '101' | '400' | '500';

/**
 * Simples Nacional activity code of each item (`cAtivSN`, NT 2026.005): 01 resale or own industrialization
 * (Anexo I), 02 other goods without ICMS (Anexo I), 03 and 04 the same with incentive in the Zona Franca
 * de Manaus (Anexo II), 90 not taxable.
 */
export type NfeCAtivSN = '01' | '02' | '03' | '04' | '90';

export const NFE_CATIVSN_VALUES: readonly NfeCAtivSN[] = [
  '01',
  '02',
  '03',
  '04',
  '90',
];

/**
 * CST of the ICMS of the regime normal (CRT 3) that RGNotas issues: 00 taxed, 20 with a reduced base,
 * 40 exempt, 41 not taxed, 50 suspended, 51 deferred, 60 charged before by substitution, 90 others.
 * 10, 30 and 70 (with ICMS-ST to charge) are not issued yet.
 */
export type NfeIcmsCst = '00' | '20' | '40' | '41' | '50' | '51' | '60' | '90';

export const NFE_ICMS_CST_VALUES: readonly NfeIcmsCst[] = [
  '00',
  '20',
  '40',
  '41',
  '50',
  '51',
  '60',
  '90',
];

/** CST of an item: the company defaults plus 10 (ICMS and ICMS-ST charged by the issuer, NF-e only). */
export const NFE_ITEM_ICMS_CST_VALUES: readonly string[] = [
  '00',
  '10',
  ...NFE_ICMS_CST_VALUES.filter((cst) => cst !== '00'),
];

export const NFE_CSOSN_VALUES: readonly NfeCsosn[] = [
  '102',
  '101',
  '400',
  '500',
];

/**
 * The CRT that follows the company's tax regime (its fiscal profile): MEI is 4, Simples Nacional is
 * 1, Lucro Presumido and Lucro Real are 3 (regime normal). Any other regime has no CRT: null.
 */
export function crtForRegime(taxRegime: string | null | undefined): Crt | null {
  if (taxRegime === 'MEI') return 4;
  if (taxRegime === 'SIMPLES_NACIONAL') return 1;
  if (taxRegime === 'LUCRO_PRESUMIDO' || taxRegime === 'LUCRO_REAL') return 3;
  return null;
}

export interface NfeSettings {
  companyId: string;
  tenantId: string;
  stateRegistration: string | null;
  crt: Crt | null;
  defaultSeries: number;
  /** Series of the NFC-e (model 65), apart from the NF-e one. */
  nfceDefaultSeries: number;
  /** @deprecated Ignored: the NFC-e always goes off-line by itself when the SEFAZ cannot be reached. */
  nfceAutoOffline: boolean;
  defaultNatOp: string;
  defaultCsosn: NfeCsosn;
  defaultOrigin: number;
  defaultPisCst: string;
  defaultCofinsCst: string;
  /** Credit rate of the Simples Nacional (`pCredSN`, percent, up to 4 places); needed for CSOSN 101. */
  pCredSN: string | null;
  /**
   * IBS/CBS of the Simples Nacional (NT 2026.005) in the XML: `cAtivSN` on each item and the `IBSCBS`
   * group with `gTribSN`. Off by default; only for CRT 1 and, for now, only in homologação.
   */
  ibsCbsSimples: boolean;
  cAtivSN: NfeCAtivSN;
  /** Effective IBS and CBS rates of the Simples Nacional (percent, 4-place text), from the accountant. */
  pIBSSN: string | null;
  pCBSSN: string | null;
  /** Regime normal (CRT 3) only: the default CST of the ICMS of the items. */
  defaultIcmsCst: NfeIcmsCst;
  /** Regime normal (CRT 3) only: the default ICMS, PIS and COFINS rates (percent, 4-place text). */
  pICMS: string | null;
  pPIS: string | null;
  pCOFINS: string | null;
  enabledAt: Date | null;
  /** The last conclusive answer of the SEFAZ consulta about the IE saved above, when there is one. */
  registrationCheck?: RegistrationCheck | null;
}

/** What the customer may set. CSC and contingency are reserved for later phases. */
export interface NfeSettingsInput {
  /** Left out, the IE the SEFAZ consulta finds (when there is exactly one enabled) is used. */
  stateRegistration?: string;
  /** Only an override: left out, the CRT follows the tax regime of the company. */
  crt?: Crt | null;
  defaultSeries?: number;
  nfceDefaultSeries?: number;
  nfceAutoOffline?: boolean;
  defaultNatOp?: string;
  defaultCsosn?: NfeCsosn;
  defaultOrigin?: number;
  defaultPisCst?: string;
  defaultCofinsCst?: string;
  /** Percent, 0 to 100, up to 4 places. Left out, the stored value stays; `null` clears it. */
  pCredSN?: number | null;
  /** Left out, the stored value stays (as for every IBS/CBS field below). */
  ibsCbsSimples?: boolean;
  cAtivSN?: NfeCAtivSN;
  /** Percent, 0 to 100, up to 4 places; `null` clears it. */
  pIBSSN?: number | null;
  pCBSSN?: number | null;
  /** Regime normal (CRT 3): left out, the stored value stays (as for the three rates below). */
  defaultIcmsCst?: NfeIcmsCst;
  /** Percent, 0 to 100, up to 4 places; `null` clears it. */
  pICMS?: number | null;
  pPIS?: number | null;
  pCOFINS?: number | null;
}

type RateField = 'pCredSN' | 'pIBSSN' | 'pCBSSN' | 'pICMS' | 'pPIS' | 'pCOFINS';

/** What the repository saves: every editable field set; the rates already as 4-place text. */
export type NfeSettingsToSave = Required<Omit<NfeSettingsInput, RateField>> & {
  pCredSN: string | null;
  pIBSSN: string | null;
  pCBSSN: string | null;
  pICMS: string | null;
  pPIS: string | null;
  pCOFINS: string | null;
};

export const NFE_SETTINGS_DEFAULTS = {
  defaultSeries: 1,
  nfceDefaultSeries: 1,
  nfceAutoOffline: false,
  defaultNatOp: 'Venda de mercadoria',
  defaultCsosn: '102' as NfeCsosn,
  defaultOrigin: 0,
  defaultPisCst: '49',
  defaultCofinsCst: '49',
  ibsCbsSimples: false,
  cAtivSN: '01' as NfeCAtivSN,
  defaultIcmsCst: '00' as NfeIcmsCst,
} as const;

/** PIS and COFINS of the regime normal: 01, taxed at the basic rate (the Simples uses 49). */
export const NFE_NORMAL_PIS_COFINS_CST = '01';

/** PIS/COFINS by rate over the value (`Aliq`). */
export const NFE_PIS_COFINS_ALIQ_CSTS: readonly string[] = ['01', '02'];
/** PIS/COFINS not taxed: zero rate, monophase, suspension, exemption and the like (`NT`). */
export const NFE_PIS_COFINS_NT_CSTS: readonly string[] = [
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
];
/** PIS/COFINS of other operations (`Outr`), by value; 49 is the zeroed one of the Simples. */
export const NFE_PIS_COFINS_OUTR_CSTS: readonly string[] = [
  '49',
  '50',
  '51',
  '52',
  '53',
  '54',
  '55',
  '56',
  '60',
  '61',
  '62',
  '63',
  '64',
  '65',
  '66',
  '67',
  '70',
  '71',
  '72',
  '73',
  '74',
  '75',
  '98',
  '99',
];
/** Every PIS/COFINS CST RGNotas issues (03, by quantity, is not done). */
export const NFE_PIS_COFINS_CST_VALUES: readonly string[] = [
  ...NFE_PIS_COFINS_ALIQ_CSTS,
  ...NFE_PIS_COFINS_NT_CSTS,
  ...NFE_PIS_COFINS_OUTR_CSTS,
];
