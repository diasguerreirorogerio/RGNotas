import type {
  NfeCAtivSN,
  NfeSettings,
} from '@/modules/company/domain/nfe-settings';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import { Decimal } from '@/shared/types/money';
import { paymentCard } from './card';
import type { NfceCard, NfeAddress, NfeRecipient } from './nfe-document';
import type { NfeItemCalc, NfeItemTax } from './nfe-item';
import type { NfeInput, NfeItemBatchInput, NfeItemTaxInput } from './nfe-input';
import type { NfeItemBatch } from './item-batch';
import { chargesIcmsSt, computeIcmsSt, type IcmsSt } from './icms-st';
import { billingOf, type NfeBilling } from './billing';
import { transportOf, type NfeTransport } from './transport';
import { applyTaxDefaults, deriveIdDest } from './tax-defaults';
import {
  computeTotals,
  toCents,
  type NfeItemAmounts,
  type NfeTotals,
} from './totals';

/**
 * IBS/CBS of the Simples Nacional (NT 2026.005) the company turned on: the activity code of the items
 * and the effective rates (percent, 4-place text) the accountant informs.
 */
export interface NfeIbsCbsSimples {
  cAtivSN: NfeCAtivSN;
  pIBSSN: string;
  pCBSSN: string;
}

/** The issuer as the XML needs it (company data plus its NF-e settings). */
export interface NfeIssuer {
  cnpj: string;
  legalName: string;
  tradeName: string | null;
  uf: string;
  /** IBGE code of the UF (cUF). */
  cUF: string;
  stateRegistration: string;
  crt: number | null;
  address: NfeAddress;
  /** Null (or absent) while the switch is off, the CRT is not 1 or a rate is missing. */
  ibsCbsSimples?: NfeIbsCbsSimples | null;
}

export interface NfeDraftItem {
  nItem: number;
  code: string;
  gtin: string | null;
  description: string;
  ncm: string;
  cest: string | null;
  cfop: string;
  unit: string;
  /** 4 decimals. */
  quantity: string;
  /** 10 decimals. */
  unitPrice: string;
  tax: NfeItemTax;
  amounts: NfeItemAmounts;
  /** Filled by the fiscal engine after the draft is built; null until then. */
  calc: NfeItemCalc | null;
  /** Lot and expiry (`rastro`); left out, none. */
  batches?: NfeItemBatch[];
  /**
   * ICMS-ST charged by the issuer (CSOSN 201/202, CST 10), worked out with the draft so `vNF` already
   * includes it; the fiscal engine moves it into `calc`, which is what is stored.
   */
  icmsSt?: IcmsSt | null;
}

export interface NfeDraftPayment {
  tPag: string;
  cents: number;
  /** NFC-e only. */
  card?: NfceCard;
}

/** A normalized request: what the validators check and the builder turns into XML. */
export interface NfeDraft {
  /** 55 = NF-e, 65 = NFC-e. */
  model: 55 | 65;
  environment: ExecutionEnvironment;
  issuer: NfeIssuer;
  natOp: string;
  finNfe: number;
  /** 0 entrada, 1 saída. Left out (older stored drafts, the NFC-e), 1. */
  tpNf?: 0 | 1;
  /** Access keys of the referenced notes (`NFref/refNFe`), in order. Left out, none. */
  references?: string[];
  tpImp: number;
  indPres: number;
  indFinal: number;
  idDest: 1 | 2;
  /** Null on a NFC-e sold to an unidentified consumer; never on an NF-e. */
  recipient: NfeRecipient | null;
  items: NfeDraftItem[];
  totals: NfeTotals;
  payments: NfeDraftPayment[];
  changeCents: number;
  /** `cobr` of the NF-e: invoice and installments. Left out, none (and never on the NFC-e). */
  billing?: NfeBilling;
  /** `transp` of the NF-e; left out (older stored drafts, the NFC-e), no transport (`modFrete` 9). */
  transport?: NfeTransport;
  additionalInfo: string | null;
  externalId: string | null;
  /** Whether the customer gets the documents by e-mail (default true). */
  sendEmail?: boolean;
}

const clean = (value: string): string => value.trim();
const orNull = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text ? text : null;
};
const digits = (value: string): string => value.replace(/\D/g, '');
/** CPF/CNPJ without punctuation; the alphanumeric CNPJ keeps its letters. */
const taxIdOf = (value: string): string =>
  value.replace(/[.\s/-]/g, '').toUpperCase();

/** What an NF-e and a NFC-e share: the items with their taxes and totals, payments and free text. */
export type NfeDraftBody = Pick<
  NfeDraft,
  | 'natOp'
  | 'items'
  | 'totals'
  | 'payments'
  | 'changeCents'
  | 'additionalInfo'
  | 'externalId'
  | 'sendEmail'
>;

export type NfeDraftSettings = Pick<
  NfeSettings,
  | 'defaultNatOp'
  | 'defaultOrigin'
  | 'defaultCsosn'
  | 'defaultPisCst'
  | 'defaultCofinsCst'
> &
  Partial<Pick<NfeSettings, 'crt' | 'defaultIcmsCst' | 'pICMS'>>;

/** The ST of an item that charges it and has its rates; null otherwise (the validator says what is missing). */
function icmsStOf(
  input: NfeItemTaxInput | undefined,
  tax: NfeItemTax,
  amounts: NfeItemAmounts,
  companyPICMS: string | number | null | undefined,
): IcmsSt | null {
  if (!chargesIcmsSt(tax)) return null;
  const pICMS = input?.pICMS ?? companyPICMS ?? undefined;
  if (
    input?.pMVAST === undefined ||
    input.pICMSST === undefined ||
    pICMS === undefined ||
    pICMS === null
  )
    return null;
  return computeIcmsSt(amounts, {
    pMVAST: input.pMVAST,
    pICMSST: input.pICMSST,
    pICMS,
    ...(input.pRedBCST !== undefined && { pRedBCST: input.pRedBCST }),
  });
}

function batchOf(batch: NfeItemBatchInput): NfeItemBatch {
  return {
    number: clean(batch.number),
    quantity: new Decimal(batch.quantity).toFixed(3),
    manufacturedOn: batch.manufacturedOn,
    expiresOn: batch.expiresOn,
    ...(batch.aggregationCode?.trim() && {
      aggregationCode: clean(batch.aggregationCode),
    }),
  };
}

export function buildDraftBody(
  input: Pick<
    NfeInput,
    | 'natOp'
    | 'items'
    | 'payments'
    | 'change'
    | 'additionalInfo'
    | 'externalId'
    | 'sendEmail'
  >,
  settings: NfeDraftSettings,
): NfeDraftBody {
  const taxes = applyTaxDefaults(input.items, settings);
  const goods = computeTotals(input.items);
  const icmsSt = input.items.map((item, index) =>
    icmsStOf(item.tax, taxes[index], goods.items[index], settings.pICMS),
  );
  const vST = icmsSt.reduce(
    (sum, st) => sum + (st ? toCents(st.vICMSST) : 0),
    0,
  );
  // vNF = goods - discount + freight + insurance + other + ICMS-ST (W16).
  const totals = { ...goods, vNF: goods.vNF + vST };
  return {
    natOp: clean(input.natOp ?? settings.defaultNatOp),
    items: input.items.map((item, index) => ({
      nItem: index + 1,
      code: clean(item.code),
      gtin: orNull(item.gtin),
      description: clean(item.description),
      ncm: clean(item.ncm),
      cest: orNull(item.cest),
      cfop: clean(item.cfop),
      unit: clean(item.unit),
      quantity: new Decimal(item.quantity).toFixed(4),
      unitPrice: new Decimal(item.unitPrice).toFixed(10),
      tax: taxes[index],
      amounts: totals.items[index],
      calc: null,
      ...(item.batches?.length && { batches: item.batches.map(batchOf) }),
      ...(icmsSt[index] && { icmsSt: icmsSt[index] }),
    })),
    totals,
    payments: input.payments.map((p) => ({
      tPag: clean(p.tPag),
      cents: toCents(p.amount),
      card: paymentCard(p.tPag.trim(), p.card),
    })),
    changeCents: toCents(input.change ?? 0),
    additionalInfo: orNull(input.additionalInfo),
    externalId: orNull(input.externalId),
    ...(input.sendEmail === false ? { sendEmail: false } : {}),
  };
}

export function buildDraft(
  input: NfeInput,
  issuer: NfeIssuer,
  settings: NfeDraftSettings,
  environment: ExecutionEnvironment,
): NfeDraft {
  const address = input.recipient.address;
  const recipientUf = clean(address.state).toUpperCase();
  const indIeDest = input.recipient.indIeDest as 1 | 2 | 9;
  return {
    ...buildDraftBody(input, settings),
    model: 55,
    environment,
    issuer,
    finNfe: input.finNfe ?? 1,
    tpNf: input.tpNf === 0 ? 0 : 1,
    references: (input.references ?? []).map((key) =>
      key.replace(/\s/g, '').toUpperCase(),
    ),
    tpImp: input.tpImp ?? 1,
    ...(billingOf(input.billing) ? { billing: billingOf(input.billing) } : {}),
    transport: transportOf(input.transport),
    indPres: 1,
    // A contributor buys for resale or use (0); anyone else is a final consumer (1).
    indFinal: indIeDest === 1 ? 0 : 1,
    idDest: deriveIdDest(issuer.uf, recipientUf),
    recipient: {
      taxId: taxIdOf(input.recipient.taxId),
      name: clean(input.recipient.name),
      indIeDest,
      stateRegistration: orNull(
        input.recipient.stateRegistration?.replace(/[.\s/-]/g, ''),
      ),
      email: orNull(input.recipient.email),
      address: {
        street: clean(address.street),
        number: clean(address.number),
        complement: orNull(address.complement),
        district: clean(address.district),
        zip: digits(address.zip),
        cityCode: clean(address.cityCode),
        city: clean(address.city),
        state: recipientUf,
      },
    },
  };
}
