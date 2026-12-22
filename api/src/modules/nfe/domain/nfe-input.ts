import type { NfeBillingInput } from './billing';
import type { NfceCard } from './nfe-document';
import type { NfeTransportInput } from './transport';

/**
 * What the customer sends to `POST /v1/invoices` (`type: "nfe"`) and `POST /v1/invoices/validate`, already parsed by the
 * DTO (camelCase). Money and quantities arrive as JSON numbers and are read with `Decimal` from
 * their shortest text form, never through float arithmetic.
 */
export interface NfeAddressInput {
  street: string;
  number: string;
  complement?: string | null;
  district: string;
  zip: string;
  cityCode: string;
  city: string;
  state: string;
}

export interface NfeRecipientInput {
  taxId: string;
  name: string;
  indIeDest: number;
  stateRegistration?: string | null;
  email?: string | null;
  address: NfeAddressInput;
}

export interface NfeItemTaxInput {
  origin?: number;
  csosn?: string;
  pisCst?: string;
  cofinsCst?: string;
  /** CSOSN 101: credit rate (percent) and value; left out, the company rate and item value x rate. */
  pCredSN?: number;
  vCredICMSSN?: number;
  /** CSOSN 500, informational: only what the customer sends goes to the XML. */
  vBCSTRet?: number;
  pST?: number;
  vICMSSubstituto?: number;
  vICMSSTRet?: number;
  /**
   * Regime normal (CRT 3): CST of the ICMS (left out, the one of the company settings) and the rates in
   * percent (left out, the ones of the company settings); `pRedBC` is the reduction of the base (CST 20).
   */
  cst?: string;
  pICMS?: number;
  pRedBC?: number;
  pPIS?: number;
  pCOFINS?: number;
  /**
   * ICMS-ST charged by the issuer (CSOSN 201/202, CST 10; NF-e only): the MVA (percent, already
   * adjusted when interstate), the internal rate of the destination and an optional reduction of the
   * ST base. The rate of the operation itself is `pICMS` (left out, the one of the company settings).
   */
  pMVAST?: number;
  pICMSST?: number;
  pRedBCST?: number;
  /**
   * DIFAL (CRT 3, NF-e to another state for a final consumer who is not a contributor): the internal
   * ICMS rate of the destination, its FCP and which base it uses (`single`, the default, or `double`).
   */
  pICMSUFDest?: number;
  pFCPUFDest?: number;
  difalBase?: 'single' | 'double';
}

export interface NfeItemInput {
  code: string;
  gtin?: string | null;
  description: string;
  ncm: string;
  cest?: string | null;
  cfop: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  freight?: number;
  insurance?: number;
  other?: number;
  /** Approximate taxes of the item; left out, the IBPT table fills it. */
  vTotTrib?: number;
  tax?: NfeItemTaxInput;
  /** Lot and expiry of the product (`rastro`); left out, none. */
  batches?: NfeItemBatchInput[];
}

export interface NfeItemBatchInput {
  number: string;
  quantity: number;
  /** `YYYY-MM-DD`. */
  manufacturedOn: string;
  /** `YYYY-MM-DD`. */
  expiresOn: string;
  aggregationCode?: string;
}

export interface NfePaymentInput {
  tPag: string;
  amount: number;
  /** Cards, PIX and other electronic payments; left out, `tPag` 03, 04 and 17 get `tpIntegra` 2. */
  card?: Partial<NfceCard>;
}

export interface NfeInput {
  companyId: string;
  natOp?: string;
  /** 1 normal, 2 complementar, 4 devolução (3, ajuste, is not supported). */
  finNfe?: number;
  /** 0 entrada, 1 saída (default). An entrada is only a devolução: goods a customer sends back. */
  tpNf?: number;
  /** Access keys (44 digits) of the notes this one refers to (`NFref/refNFe`); required with finNfe 2 or 4. */
  references?: string[];
  tpImp?: number;
  recipient: NfeRecipientInput;
  items: NfeItemInput[];
  payments: NfePaymentInput[];
  change?: number;
  /** Invoice and installments (`cobr`) of a sale paid in installments; left out, none. NF-e only. */
  billing?: NfeBillingInput;
  /** Freight mode, carrier, vehicle and volumes (`transp`); left out, no transport (`modFrete` 9). */
  transport?: NfeTransportInput;
  additionalInfo?: string;
  externalId?: string;
  /** Send the NF-e to the recipient's e-mail once it is authorized (default true). */
  sendEmail?: boolean;
}
