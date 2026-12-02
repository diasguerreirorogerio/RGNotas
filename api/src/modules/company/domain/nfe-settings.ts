import type { RegistrationCheck } from './nfe-registration';

/** 1 = Simples Nacional, 4 = Simples Nacional MEI (the only regimes of the NF-e phase 1). */
export type Crt = 1 | 4;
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

export const NFE_CSOSN_VALUES: readonly NfeCsosn[] = [
  '102',
  '101',
  '400',
  '500',
];

/**
 * The CRT that follows the company's tax regime (its fiscal profile): MEI is 4 and Simples
 * Nacional is 1. Any other regime has no NF-e CRT in phase 1, so the answer is null.
 */
export function crtForRegime(taxRegime: string | null | undefined): Crt | null {
  if (taxRegime === 'MEI') return 4;
  if (taxRegime === 'SIMPLES_NACIONAL') return 1;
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
}

type RateField = 'pCredSN' | 'pIBSSN' | 'pCBSSN';

/** What the repository saves: every editable field set; the rates already as 4-place text. */
export type NfeSettingsToSave = Required<Omit<NfeSettingsInput, RateField>> & {
  pCredSN: string | null;
  pIBSSN: string | null;
  pCBSSN: string | null;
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
} as const;
