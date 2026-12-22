import { errorCodeKey, fieldIssues } from "./api-errors";
import { maskCurrency } from "./masks";
import type { PurchaseReturnDraft } from "./types";
import { NFE_ITEM_CSOSNS, type NfeItemCsosn, type NfeCreateInput, type NfeDocument, type NfeFreightMode, type NfeItemInput, type NfeTransport } from "./nfe";

/** What the person types: everything is text until it is sent. */
export interface NfeItemForm { code: string; description: string; ncm: string; cfop: string; unit: string; quantity: string; unitPrice: string; csosn: "" | NfeItemCsosn; /** Simples credit rate (%) of this item, as typed; only used with CSOSN 101 and 201. Empty: the company rate is used. */ pCredSN?: string; /** ICMS-ST (CSOSN 201/202), as typed: MVA, internal rate of the destination and the rate of the operation itself (%). */ pMVAST?: string; pICMSST?: string; pICMS?: string; /** Optional amounts of the item (BRL, as typed): discount, freight, insurance and other expenses. Empty: not sent. */ discount?: string; freight?: string; insurance?: string; other?: string; /** True once the person typed the CFOP: it is then no longer suggested from the recipient's state. */ cfopManual?: boolean; /** One lot of the product, as typed: number, manufacture and expiry (YYYY-MM-DD); the whole quantity of the item comes from it. */ lotNumber?: string; lotManufacturedOn?: string; lotExpiresOn?: string }
export interface NfePaymentForm { tPag: string; amount: string }
/** One installment as typed: the due date (YYYY-MM-DD, from a date input) and the value (BRL). */
export interface NfeInstallmentForm { dueDate: string; amount: string }
/** Freight as typed: "9" (no transport) hides the rest. One line of volumes covers almost every note. */
export interface NfeTransportForm {
  modFrete: "0" | "1" | "2" | "3" | "4" | "9";
  carrierTaxId: string; carrierName: string; carrierIe: string; carrierAddress: string; carrierCity: string; carrierState: string;
  plate: string; plateState: string; rntc: string;
  quantity: string; species: string; brand: string; numbering: string; netWeight: string; grossWeight: string;
}
export interface NfeFormState {
  companyId: string;
  natOp: string;
  /** Purpose (finNFe): "1" normal, "2" complementar, "4" devolução. */
  finNfe: "1" | "2" | "4";
  /** Direction (tpNF) of a devolução: "0" entrada (a customer returns goods), "1" saída (goods go back to a supplier). */
  tpNf: "0" | "1";
  /** Access keys of the notes it refers to, one per line (spaces are ignored). */
  references: string;
  recipient: { taxId: string; name: string; indIeDest: "1" | "2" | "9"; stateRegistration: string; email: string; street: string; number: string; complement: string; district: string; zip: string; cityCode: string; city: string; state: string };
  items: NfeItemForm[];
  payments: NfePaymentForm[];
  change: string;
  /** Installments of a sale paid in parts; empty (or absent in older drafts): none. */
  installments?: NfeInstallmentForm[];
  /** Left out (older drafts): no transport. */
  transport?: NfeTransportForm;
  additionalInfo: string;
  sendEmail: boolean;
}

/** Payment means the SEFAZ knows (tPag); the ones people use most come first. "90" (sem pagamento) is only offered on a devolução. */
export const PAYMENT_MEANS = ["17", "01", "03", "04", "15", "99", "90"] as const;

export const emptyItem = (): NfeItemForm => ({ code: "", description: "", ncm: "", cfop: "5102", unit: "UN", quantity: "1", unitPrice: "", csosn: "" });
export const emptyPayment = (): NfePaymentForm => ({ tPag: "17", amount: "" });
export const FREIGHT_MODES = ["9", "0", "1", "2", "3", "4"] as const;
export const emptyTransport = (): NfeTransportForm => ({
  modFrete: "9", carrierTaxId: "", carrierName: "", carrierIe: "", carrierAddress: "", carrierCity: "", carrierState: "",
  plate: "", plateState: "", rntc: "", quantity: "", species: "", brand: "", numbering: "", netWeight: "", grossWeight: "",
});
export const emptyForm = (companyId = ""): NfeFormState => ({
  companyId, natOp: "", finNfe: "1", tpNf: "1", references: "",
  recipient: { taxId: "", name: "", indIeDest: "9", stateRegistration: "", email: "", street: "", number: "", complement: "", district: "", zip: "", cityCode: "", city: "", state: "" },
  items: [emptyItem()], payments: [emptyPayment()], change: "", transport: emptyTransport(), additionalInfo: "", sendEmail: true,
});

const text = (value: string) => value.trim();
const optional = (value: string) => (value.trim() === "" ? undefined : value.trim());
/** Accepts "10,5", "10.5" and the BRL mask "1.234,56". */
export const toNumber = (value: string) => {
  const text = value.trim();
  return Number(text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text);
};

/** A number as the BRL input shows it: 12.5 becomes "12,50". */
export const toMoneyText = (value: number | string): string => {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  // A price with more than 2 decimals (the NF-e allows 10) is kept as it is, not rounded.
  if (Math.abs(number * 100 - Math.round(number * 100)) > 1e-6) return String(number).replace(".", ",");
  return maskCurrency(String(Math.round(number * 100)));
};

/** The CFOP that fits the operation: 5102 inside the state of the issuer, 6102 for another state. Empty until both are known. */
export function suggestedCfop(issuerState: string | undefined, recipientState: string): string {
  const from = (issuerState ?? "").trim().toUpperCase();
  const to = recipientState.trim().toUpperCase();
  if (from.length !== 2 || to.length !== 2) return "";
  return from === to ? "5102" : "6102";
}

/** NCM as people read it: 6109.10.00 (the API gets only the 8 digits). */
export const maskNcm = (value: string): string => value.replace(/\D/g, "").slice(0, 8).replace(/^(\d{4})(\d)/, "$1.$2").replace(/^(\d{4})\.(\d{2})(\d)/, "$1.$2.$3");

/** The quantity of an item times its price, in cents, so a line total never meets a float. */
export const lineTotal = (item: Pick<NfeItemForm, "quantity" | "unitPrice">): number => {
  const value = toNumber(item.quantity) * toNumber(item.unitPrice);
  return Number.isFinite(value) ? Math.round((value + Number.EPSILON) * 100) / 100 : 0;
};

/** State registration (IE) example for a UF, to show as the placeholder. */
const IE_EXAMPLES: Record<string, string> = { SP: "110.042.490.114", RJ: "99.999.99-3", MG: "062.307.904/0081", RS: "096/3277812", PR: "123.45678-50", SC: "251.040.852", BA: "123456-63", GO: "10.987.654-7", PE: "0321418-40", CE: "06.000001-5", DF: "07.300001.001-09" };
export const ieExample = (uf: string): string => IE_EXAMPLES[uf.trim().toUpperCase()] ?? "110042490114";

/** The tax of an item: its CSOSN, and its own credit rate only when the person typed one for CSOSN 101. */
export function itemTax(item: NfeItemForm): NfeItemInput["tax"] | undefined {
  if (!item.csosn) return undefined;
  const rate = toNumber(item.pCredSN ?? "");
  const credit = (item.csosn === "101" || item.csosn === "201") && rate > 0 ? { pCredSN: rate } : {};
  if (item.csosn !== "201" && item.csosn !== "202") return { csosn: item.csosn, ...credit };
  const st = (text: string | undefined) => (text?.trim() ? toNumber(text) : undefined);
  const pMVAST = st(item.pMVAST), pICMSST = st(item.pICMSST), pICMS = st(item.pICMS);
  return { csosn: item.csosn, ...credit, ...(pMVAST !== undefined && { pMVAST }), ...(pICMSST !== undefined && { pICMSST }), ...(pICMS !== undefined && { pICMS }) };
}

/** The lot of the item (`rastro`), only when the person typed the lot number: the whole quantity comes from it. */
export function itemBatches(item: NfeItemForm): Pick<NfeItemInput, "batches"> {
  const number = item.lotNumber?.trim();
  if (!number) return {};
  return { batches: [{ number, quantity: toNumber(item.quantity), manufacturedOn: item.lotManufacturedOn ?? "", expiresOn: item.lotExpiresOn ?? "" }] };
}

export const ITEM_EXTRAS = ["discount", "freight", "insurance", "other"] as const;
export type ItemExtra = (typeof ITEM_EXTRAS)[number];

/** The amount typed in an optional field of the item, in reais; 0 when empty or not a number. */
const extraAmount = (value: string | undefined): number => {
  const number = toNumber(value ?? "");
  return Number.isFinite(number) && number > 0 ? number : 0;
};

/** Discount, freight, insurance and other expenses of an item: only the ones above 0 are sent. */
export function itemExtras(item: Partial<Pick<NfeItemForm, ItemExtra>>): Partial<Record<ItemExtra, number>> {
  const result: Partial<Record<ItemExtra, number>> = {};
  for (const field of ITEM_EXTRAS) { const value = extraAmount(item[field]); if (value > 0) result[field] = value; }
  return result;
}

/** The keys typed one per line (or separated by commas), without the spaces people copy from the DANFE. */
export const referenceKeys = (value: string): string[] =>
  value.split(/[\n,;]/).map((key) => key.replace(/\s/g, "").toUpperCase()).filter((key) => key !== "");

/** finNFe, tpNF and NFref as the API takes them: a normal note sends none of them. */
function purposeInput(form: NfeFormState): Pick<NfeCreateInput, "finNfe" | "tpNf" | "references"> {
  if (form.finNfe === "1") return {};
  return {
    finNfe: Number(form.finNfe) as 2 | 4,
    ...(form.finNfe === "4" && form.tpNf === "0" ? { tpNf: 0 as const } : {}),
    references: referenceKeys(form.references),
  };
}

/** YYYY-MM-DD `days` after `from` (a YYYY-MM-DD date), counted on the calendar. */
export function addDays(from: string, days: number): string {
  const date = new Date(`${from}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Splits the total in `count` installments every `interval` days from `first` (YYYY-MM-DD). The cents
 * that do not divide evenly go to the first installment, so the sum is always the total.
 */
export function splitInstallments(total: number, count: number, first: string, interval = 30): NfeInstallmentForm[] {
  if (!(count > 0) || !(total > 0)) return [];
  const cents = Math.round(total * 100);
  const each = Math.floor(cents / count);
  return Array.from({ length: count }, (_, index) => ({
    dueDate: addDays(first, index * interval),
    amount: toMoneyText((index === 0 ? cents - each * (count - 1) : each) / 100),
  }));
}

/** The installments the API takes; rows with no date and no value are left out. */
function billingInput(installments: NfeInstallmentForm[] | undefined): Pick<NfeCreateInput, "billing"> {
  const rows = (installments ?? []).filter((row) => row.dueDate.trim() !== "" || row.amount.trim() !== "");
  return rows.length ? { billing: { installments: rows.map((row) => ({ dueDate: row.dueDate.trim(), amount: toNumber(row.amount) })) } } : {};
}

/** Weight in kg as typed ("12,5" or "1.234,567"); empty is left out. */
const weightOf = (value: string): number | undefined => (value.trim() === "" ? undefined : toNumber(value));

/** The `transport` the API takes; "9" (no transport) or no freight form sends nothing. */
export function toTransportInput(transport: NfeTransportForm | undefined): NfeTransport | undefined {
  if (!transport || transport.modFrete === "9") return undefined;
  const t = transport;
  const carrier = {
    ...(optional(t.carrierTaxId) ? { taxId: text(t.carrierTaxId) } : {}),
    ...(optional(t.carrierName) ? { name: text(t.carrierName) } : {}),
    ...(optional(t.carrierIe) ? { stateRegistration: text(t.carrierIe) } : {}),
    ...(optional(t.carrierAddress) ? { address: text(t.carrierAddress) } : {}),
    ...(optional(t.carrierCity) ? { city: text(t.carrierCity) } : {}),
    ...(optional(t.carrierState) ? { state: text(t.carrierState).toUpperCase() } : {}),
  };
  const volume = {
    ...(optional(t.quantity) ? { quantity: Math.trunc(toNumber(t.quantity)) } : {}),
    ...(optional(t.species) ? { species: text(t.species) } : {}),
    ...(optional(t.brand) ? { brand: text(t.brand) } : {}),
    ...(optional(t.numbering) ? { numbering: text(t.numbering) } : {}),
    ...(weightOf(t.netWeight) !== undefined ? { netWeight: weightOf(t.netWeight) } : {}),
    ...(weightOf(t.grossWeight) !== undefined ? { grossWeight: weightOf(t.grossWeight) } : {}),
  };
  return {
    modFrete: Number(t.modFrete) as NfeFreightMode,
    ...(Object.keys(carrier).length ? { carrier } : {}),
    ...(optional(t.plate) ? { vehicle: { plate: text(t.plate).toUpperCase(), ...(optional(t.plateState) ? { state: text(t.plateState).toUpperCase() } : {}), ...(optional(t.rntc) ? { rntc: text(t.rntc) } : {}) } } : {}),
    ...(Object.keys(volume).length ? { volumes: [volume] } : {}),
  };
}

/** The freight of a note as form fields (only the first volume line is shown). */
export function transportFromDocument(transport: NfeTransport | undefined): NfeTransportForm {
  if (!transport || transport.modFrete === 9) return emptyTransport();
  const c = transport.carrier ?? {};
  const v = transport.vehicle;
  const vol = transport.volumes?.[0] ?? {};
  const kg = (value: number | string | null | undefined) => (value === null || value === undefined ? "" : String(Number(value)).replace(".", ","));
  return {
    modFrete: String(transport.modFrete) as NfeTransportForm["modFrete"],
    carrierTaxId: c.taxId ?? "", carrierName: c.name ?? "", carrierIe: c.stateRegistration ?? "", carrierAddress: c.address ?? "", carrierCity: c.city ?? "", carrierState: c.state ?? "",
    plate: v?.plate ?? "", plateState: v?.state ?? "", rntc: v?.rntc ?? "",
    quantity: vol.quantity == null ? "" : String(vol.quantity), species: vol.species ?? "", brand: vol.brand ?? "", numbering: vol.numbering ?? "", netWeight: kg(vol.netWeight), grossWeight: kg(vol.grossWeight),
  };
}

export function toCreateInput(form: NfeFormState): NfeCreateInput {
  const r = form.recipient;
  const items: NfeItemInput[] = form.items.map((item, index) => ({
    // `cProd` is mandatory in the XML, but nobody should have to invent it: ITEM-1, ITEM-2...
    code: text(item.code) || `ITEM-${index + 1}`, description: text(item.description), ncm: text(item.ncm).replace(/\D/g, ""), cfop: text(item.cfop), unit: text(item.unit) || "UN",
    quantity: toNumber(item.quantity), unitPrice: toNumber(item.unitPrice),
    ...itemExtras(item),
    ...(itemTax(item) ? { tax: itemTax(item) } : {}),
    ...itemBatches(item),
  }));
  return {
    companyId: form.companyId,
    ...(optional(form.natOp) ? { natOp: text(form.natOp) } : {}),
    ...purposeInput(form),
    recipient: {
      taxId: text(r.taxId), name: text(r.name), indIeDest: Number(r.indIeDest) as 1 | 2 | 9,
      ...(r.indIeDest === "1" ? { stateRegistration: text(r.stateRegistration) } : {}),
      ...(optional(r.email) ? { email: text(r.email) } : {}),
      address: { street: text(r.street), number: text(r.number), ...(optional(r.complement) ? { complement: text(r.complement) } : {}), district: text(r.district), zip: text(r.zip), cityCode: text(r.cityCode), city: text(r.city), state: text(r.state).toUpperCase() },
    },
    items,
    payments: form.payments.map((payment) => ({ tPag: payment.tPag, amount: toNumber(payment.amount) })),
    // Change only exists for cash: a leftover value of another means is never sent.
    ...(optional(form.change) && form.payments.some((payment) => payment.tPag === "01") ? { change: toNumber(form.change) } : {}),
    ...(form.finNfe === "1" ? billingInput(form.installments) : {}),
    ...(toTransportInput(form.transport) ? { transport: toTransportInput(form.transport) } : {}),
    ...(optional(form.additionalInfo) ? { additionalInfo: text(form.additionalInfo) } : {}),
    sendEmail: form.sendEmail,
  };
}

/** The items of a note as form fields, with the discount, freight, insurance and other expenses it carries. */
export function itemsFromDocument(doc: NfeDocument): NfeItemForm[] {
  const money = (value: string | undefined) => (Number(value) > 0 ? toMoneyText(value as string) : "");
  return doc.items.map((item) => ({
    code: item.code, description: item.description, ncm: item.ncm, cfop: item.cfop, unit: item.unit, quantity: String(Number(item.quantity)), unitPrice: toMoneyText(item.unitPrice), cfopManual: true,
    csosn: NFE_ITEM_CSOSNS.find((csosn) => csosn === item.tax?.csosn) ?? "", pCredSN: item.tax?.pCredSN == null ? "" : String(item.tax.pCredSN).replace(".", ","),
    discount: money(item.discount), freight: money(item.freight), insurance: money(item.insurance), other: money(item.other),
  }));
}

/** A copied note with one payment: that payment is always the total of the note, so a stale value never blocks the emission. Several payments are left as they are. */
export function paymentsFor<P extends NfePaymentForm>(items: NfeItemForm[], payments: P[]): P[] {
  if (payments.length !== 1) return payments;
  const total = totalsPreview(items);
  return Math.round(toNumber(payments[0].amount) * 100) === Math.round(total * 100) ? payments : [{ ...payments[0], amount: total > 0 ? toMoneyText(total) : "" }];
}

/** Fills the form with a rejected note, to fix it and send it again. */
export function fromDocument(doc: NfeDocument): NfeFormState {
  const r = doc.recipient;
  const paid = doc.payment.payments;
  const recipient = r
    ? { taxId: r.taxId, name: r.name, indIeDest: String(r.indIeDest) as "1" | "2" | "9", stateRegistration: r.stateRegistration ?? "", email: r.email ?? "", street: r.address.street, number: r.address.number, complement: r.address.complement ?? "", district: r.address.district, zip: r.address.zip, cityCode: r.address.cityCode, city: r.address.city, state: r.address.state }
    : emptyForm().recipient;
  const items = itemsFromDocument(doc);
  return {
    companyId: doc.companyId, natOp: doc.natOp,
    finNfe: doc.finNfe === 2 ? "2" : doc.finNfe === 4 ? "4" : "1", tpNf: doc.tpNf === 0 ? "0" : "1", references: (doc.references ?? []).join("\n"),
    recipient,
    items,
    payments: paymentsFor(items, paid.map((payment) => ({ tPag: payment.tPag, amount: toMoneyText(payment.amount) }))),
    change: Number(doc.payment.change) > 0 ? toMoneyText(doc.payment.change) : "",
    installments: (doc.payment.billing?.installments ?? []).map((row) => ({ dueDate: row.dueDate, amount: toMoneyText(row.amount) })),
    transport: transportFromDocument(doc.transport),
    additionalInfo: doc.additionalInfo ?? "", sendEmail: true,
  };
}

/**
 * The CFOP that returns the goods of a sale CFOP: the first digit turns the direction around (5/6
 * saída become 1/2 entrada when the customer returns the goods) and the operation becomes its
 * devolução (102 → 202, 101 → 201, 405 → 411...). Empty when the sale CFOP has no known devolução.
 */
const RETURN_OF: Record<string, string> = { "101": "201", "102": "202", "103": "203", "104": "204", "401": "410", "403": "411", "405": "411" };
export function returnCfop(saleCfop: string): string {
  const match = /^([5-7])(\d{3})$/.exec(saleCfop.trim());
  const operation = match ? RETURN_OF[match[2]] : undefined;
  if (!match || !operation) return "";
  return `${match[1] === "5" ? "1" : "2"}${operation}`;
}

/**
 * A devolução of an authorized sale: the customer sends the goods back, so the company issues an
 * entrada (tpNF 0) that refers to the sale, with the return CFOPs and no payment ("90", 0).
 */
export function returnFromDocument(doc: NfeDocument): NfeFormState {
  const base = fromDocument(doc);
  const counter = doc.type === "nfce";
  return {
    ...base,
    natOp: "Devolução de venda", finNfe: "4", tpNf: "0", references: doc.accessKey ?? "",
    // A NFC-e sold at the counter rarely has the consumer's address, which the NF-e de entrada needs: the
    // person fills it in. The consumer is never a taxpayer of ICMS here.
    recipient: counter ? { ...base.recipient, indIeDest: "9", stateRegistration: "" } : base.recipient,
    items: base.items.map((item) => ({ ...item, cfop: returnCfop(item.cfop) || item.cfop, cfopManual: true })),
    payments: [{ tPag: "90", amount: "0,00" }], change: "", sendEmail: counter ? Boolean(base.recipient.email) : base.sendEmail,
    additionalInfo: doc.accessKey ? `Devolução da ${counter ? "NFC-e" : "NF-e"} de chave ${doc.accessKey}` : "",
  };
}

/**
 * "Devolver ao fornecedor": an NF-e de saída (tpNF 1, finNFe 4) that refers to the purchase note and
 * sends its items back to the supplier with the devolução CFOP (5202, 6411...), with no payment ("90").
 * The CSOSN is left to the company's default; an item whose purchase CFOP has no known devolução keeps
 * the CFOP empty for the person to choose.
 */
export function returnFromPurchase(draft: PurchaseReturnDraft, companyId: string): NfeFormState {
  const money = (value: string | null) => (value && Number(value) > 0 ? toMoneyText(value) : "");
  const base = emptyForm(companyId);
  return {
    ...base,
    natOp: "Devolução de compra", finNfe: "4", tpNf: "1", references: draft.accessKey,
    recipient: { ...draft.supplier, email: "" },
    items: draft.items.map((item) => ({
      code: item.code, description: item.description, ncm: item.ncm, cfop: item.cfop, unit: item.unit,
      quantity: String(Number(item.quantity)), unitPrice: toMoneyText(item.unitPrice), csosn: "", cfopManual: true,
      discount: money(item.discount), freight: money(item.freight), insurance: money(item.insurance), other: money(item.other),
    })),
    payments: [{ tPag: "90", amount: "0,00" }], change: "", sendEmail: false,
    additionalInfo: `Devolução da NF-e ${draft.number} de chave ${draft.accessKey}`,
  };
}

/** A complementar of an authorized note: refers to it and keeps its CFOPs; the person types only the amounts that were missing. */
export function complementFromDocument(doc: NfeDocument): NfeFormState {
  const base = fromDocument(doc);
  return { ...base, finNfe: "2", tpNf: "1", references: doc.accessKey ?? "", additionalInfo: "" };
}

/** The total of one item in cents, as the API's vNF: goods + freight + insurance + other expenses - discount. */
type ItemAmounts = Pick<NfeItemForm, "quantity" | "unitPrice"> & Partial<Pick<NfeItemForm, ItemExtra>>;
const itemCents = (item: ItemAmounts): number => {
  const value = toNumber(item.quantity) * toNumber(item.unitPrice);
  const goods = Number.isFinite(value) ? Math.round((value + Number.EPSILON) * 100) : 0;
  const cents = (field: ItemExtra) => Math.round(extraAmount(item[field]) * 100);
  return goods + cents("freight") + cents("insurance") + cents("other") - cents("discount");
};

/** The total of one item in reais, with its freight, insurance, other expenses and discount. */
export const itemTotal = (item: ItemAmounts): number => itemCents(item) / 100;

/** For display only: the API calculates the real totals. Each item is rounded to cents (half up) like the invoice. */
export function totalsPreview(items: ItemAmounts[]): number {
  return items.reduce((sum, item) => sum + itemCents(item), 0) / 100;
}

/** Payments minus change, in whole cents, so the check never meets a float. */
export function paidPreview(payments: NfePaymentForm[], change: string): number {
  const cents = payments.reduce((sum, payment) => { const value = toNumber(payment.amount); return sum + (Number.isFinite(value) ? Math.round(value * 100) : 0); }, 0);
  const back = change.trim() === "" ? 0 : Math.round(toNumber(change) * 100);
  return (cents - (Number.isFinite(back) ? back : 0)) / 100;
}

/**
 * The field problems of a 400/422 as `{ "items[1].ncm": "text" }`. `translate` gets the code (as the
 * translation tables are keyed) and the API's own sentence as fallback.
 */
export function issueErrors(cause: unknown, translate: (code: string, fallback: string) => string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of fieldIssues(cause)) if (!result[issue.field]) result[issue.field] = translate(errorCodeKey(issue.code), issue.message);
  return result;
}
