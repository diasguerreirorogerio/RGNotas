import { idPath, query, request, toPage, unwrap, type Page, type PageParams } from "./api";

/**
 * NF-e (goods, model 55) through the unified `/invoices` routes: the `type` of the request or the
 * type of the document decides. Types mirror what the API answers (camelCase).
 */
type Envelope<T> = { data: T };
type ListBody<T> = { data: T[]; pagination?: { limit?: number; hasMore?: boolean; nextCursor?: string | null } };

export const NFE_STATUSES = ["queued", "contingency_pending", "processing", "authorized", "rejected", "denied", "retry_pending", "reconciliation_required", "manual_review", "cancelling", "cancelled", "discarded"] as const;
export type NfeStatus = (typeof NFE_STATUSES)[number];

/** A problem the API found in one field; `field` is a path such as `items[1].ncm`. */
export interface ValidationIssue { field: string; code: string; message: string }

export interface NfeAddress { street: string; number: string; complement?: string | null; district: string; zip: string; cityCode: string; city: string; state: string }
export interface NfeRecipient { taxId: string; name: string; indIeDest: 1 | 2 | 9; stateRegistration?: string | null; email?: string | null; address: NfeAddress }
/** CSOSN the form offers: 101 (with credit), 102, 400 (not taxed) and 500 (ICMS-ST already charged). */
export type NfeCsosn = "101" | "102" | "400" | "500";
/** The CSOSN of an NF-e item: the company defaults plus 201 and 202, which charge the ICMS-ST (NF-e only). */
export type NfeItemCsosn = NfeCsosn | "201" | "202";
export const NFE_CSOSNS: readonly NfeCsosn[] = ["101", "102", "400", "500"];
export const NFE_ITEM_CSOSNS: readonly NfeItemCsosn[] = [...NFE_CSOSNS, "201", "202"];
export interface NfeItemTaxInput { origin?: number; csosn?: string; /** Simples credit rate (%) of this item; left out, the company one is used. */ pCredSN?: number; pisCst?: string; cofinsCst?: string; /** ICMS-ST (CSOSN 201/202): MVA, internal rate of the destination and the rate of the operation itself, in percent. */ pMVAST?: number; pICMSST?: number; pICMS?: number }
/** One lot of the product (`rastro`): number, how much of the item, manufacture and expiry dates (YYYY-MM-DD). */
export interface NfeItemBatch { number: string; quantity: number | string; manufacturedOn: string; expiresOn: string; aggregationCode?: string | null }
export interface NfeItemInput { code: string; gtin?: string | null; description: string; ncm: string; cest?: string | null; cfop: string; unit: string; quantity: number; unitPrice: number; discount?: number; freight?: number; insurance?: number; other?: number; tax?: NfeItemTaxInput; batches?: NfeItemBatch[] }
export interface NfePaymentInput { tPag: string; amount: number }
/** Body of the dry-run, of the issue and of the resubmission (same body). */
/** Purpose of the NF-e (finNFe): 1 normal, 2 complementar, 4 devolução. */
export type NfeFinality = 1 | 2 | 4;
/** A sale in installments (`cobr`): the invoice and its installments. */
export interface NfeBillingInput { invoiceNumber?: string; discount?: number; installments: { dueDate: string; amount: number }[] }
/** Freight of the NF-e (`transp`): who pays (modFrete), the carrier, the vehicle and the volumes. */
export type NfeFreightMode = 0 | 1 | 2 | 3 | 4 | 9;
export interface NfeCarrier { taxId?: string | null; name?: string | null; stateRegistration?: string | null; address?: string | null; city?: string | null; state?: string | null }
export interface NfeVehicle { plate: string; state?: string | null; rntc?: string | null }
export interface NfeVolume { quantity?: number | null; species?: string | null; brand?: string | null; numbering?: string | null; netWeight?: number | string | null; grossWeight?: number | string | null }
export interface NfeTransport { modFrete: NfeFreightMode; carrier?: NfeCarrier | null; vehicle?: NfeVehicle | null; volumes?: NfeVolume[] }
export interface NfeCreateInput { companyId: string; natOp?: string; /** Left out: 1 (normal). */ finNfe?: NfeFinality; /** 0 entrada (goods a customer returns), 1 saída; left out: 1. */ tpNf?: 0 | 1; /** Access keys of the notes a complementar or devolução refers to. */ references?: string[]; recipient: NfeRecipient; items: NfeItemInput[]; payments: NfePaymentInput[]; change?: number; /** Left out: no transport (modFrete 9). */ transport?: NfeTransport; /** Installments of the invoice; left out, none. */ billing?: NfeBillingInput; additionalInfo?: string; externalId?: string; sendEmail?: boolean }

/** Card data of a payment of the NFC-e; everything is optional (`tpIntegra` 2 = not integrated). */
export interface NfceCardInput { tpIntegra?: 1 | 2; cnpj?: string; tBand?: string; cAut?: string; /** CNPJ of who receives the payment (CNPJReceb). */ cnpjReceb?: string; /** Id of the payment terminal (idTermPag). */ idTermPag?: string }
export interface NfcePaymentInput extends NfePaymentInput { card?: NfceCardInput }
/** 1 in person, 4 delivery (needs the consumer's CPF/CNPJ, name and address), 5 in person outside the establishment. */
export type NfceIndPres = 1 | 4 | 5;
/** The consumer of a NFC-e: all optional. */
export interface NfceRecipientInput { taxId?: string; name?: string; email?: string; address?: NfeAddress }
/** Body of the NFC-e (`type: "nfce"`): there is no `natOp`, the sale is always to the final consumer. */
export interface NfceCreateInput { companyId: string; recipient?: NfceRecipientInput; indPres?: NfceIndPres; items: NfeItemInput[]; payments: NfcePaymentInput[]; change?: number; additionalInfo?: string; externalId?: string; sendEmail?: boolean }

export interface NfeLastError { type: "communication" | "validation" | "configuration"; code: string; message: string; hint?: string; issues?: ValidationIssue[] }
export interface NfeItem { nItem: number; code: string; description: string; ncm: string; cfop: string; unit: string; quantity: string; unitPrice: string; total: string; discount?: string; freight?: string; insurance?: string; other?: string; tax?: { origin?: number; csosn?: string; pCredSN?: number | string | null }; batches?: NfeItemBatch[] }
export type NfeKind = "nfe" | "nfce";
export interface NfeDocument {
  type: NfeKind; id: string; companyId: string; environment: "test" | "live"; status: NfeStatus; series: number | null; number: number | null; accessKey: string | null;
  issuedAt: string | null; authorizedAt: string | null; protocol: string | null; cStat: string | null; xMotivo: string | null; cancelReason: string | null; cancelRequestedAt: string | null;
  natOp: string; /** NF-e only: 1 normal, 2 complementar, 4 devolução; 0 entrada / 1 saída; the keys it refers to. */ finNfe?: number; tpNf?: number; references?: string[];
  /** Null on a NFC-e sold without identifying the consumer. */ recipient: NfeRecipient | null; items: NfeItem[]; totals: { vProd: string; vDesc: string; vFrete: string; vSeg: string; vOutro: string; vNF: string };
  payment: { payments: { tPag: string; amount: string; card?: { tpIntegra: 1 | 2; cnpj: string | null; tBand: string | null; cAut: string | null; cnpjReceb?: string | null; idTermPag?: string | null } }[]; change: string; billing?: { invoiceNumber: string | null; original: string; discount: string; net: string; installments: { number: string; dueDate: string; amount: string }[] } }; /** Absent on older answers; always modFrete 9 on a NFC-e. */ transport?: NfeTransport; additionalInfo: string | null; externalId: string | null;
  /** NFC-e only: the text of the QR Code (v3, no CSC) and the page where the consumer looks the note up. */
  qrCode?: string | null; urlChave?: string | null;
  /** NFC-e issued off-line (`tpEmis` 9): when, why, and the 24 h limit to transmit it. Null when it was issued online. */
  contingencyAt?: string | null; contingencyReason?: string | null; contingencyDeadlineAt?: string | null;
  /** NF-e only: the `tpEmis` of the key. 1 normal, 6 SVC-AN, 7 SVC-RS (issued through the SEFAZ Virtual de Contingência). */
  emissionType?: 1 | 6 | 7;
  documentsReady: boolean; documentsReadyAt: string | null; emailStatus: string | null; emailSentAt: string | null; attempt: number; lastError: NfeLastError | null; nextCheckAt: string | null; createdAt: string; updatedAt: string;
}
export interface NfeAccepted { type: NfeKind; id: string; status: NfeStatus; replayed?: true }
/** One line of the timeline: a state the note went through, or a fiscal event (cancellation, correction letter). */
export interface NfeTimelineEntry { kind: "status" | "event"; at: string; status: string; from: string | null; tpEvento: string | null; sequence: number | null; eventId: string | null; text?: string | null; cStat: string | null; xMotivo: string | null }
export interface NfeFiscalEvent { id: string; documentId: string; type: "cancellation" | "correction"; sequence: number; status: string; text: string; protocol: string | null; cStat: string | null; xMotivo: string | null }
export interface NfeInutilization { id: string; companyId: string; series: number; start: number; end: number; justification: string; status: "pending" | "homologada" | "rejected"; protocol: string | null; cStat: string | null; xMotivo: string | null; createdAt: string; replayed?: true }
export interface NfeNumberGap { companyId: string; series: number; start: number; end: number }
export type NfeMissingField = string;
/** Simples Nacional activity code of the items (`cAtivSN`, NT 2026.005). */
export type NfeCAtivSN = "01" | "02" | "03" | "04" | "90";
export const NFE_CATIVSN: readonly NfeCAtivSN[] = ["01", "02", "03", "04", "90"];

/** CST of the ICMS of the regime normal (CRT 3) that RGNotas issues. */
export const NFE_ICMS_CSTS = ["00", "20", "40", "41", "50", "51", "60", "90"] as const;
export type NfeIcmsCst = (typeof NFE_ICMS_CSTS)[number];
export interface NfeSettings {
  companyId: string; stateRegistration: string | null; crt: number | null; /** Tax regime of the company (its fiscal profile), as the company API names it: `Simples Nacional`, `MEI`... */ taxRegime?: string | null; defaultSeries: number; /** Series of the NFC-e (1 when never set). */ nfceDefaultSeries?: number; /** @deprecated Ignored: the NFC-e always goes off-line by itself when the SEFAZ cannot be reached. */ nfceAutoOffline?: boolean; defaultNatOp: string; defaultCsosn: string; /** Simples credit rate (%) used by CSOSN 101. */ pCredSN?: number | null; /** IBS/CBS of the Simples Nacional in the XML (NT 2026.005): off by default, CRT 1 only, homologação only for now. */ ibsCbsSimples?: boolean; /** Simples Nacional activity code of the items (01 by default). */ cAtivSN?: NfeCAtivSN; /** Effective IBS and CBS rates (%) of the Simples Nacional, from the accountant. */ pIBSSN?: number | null; pCBSSN?: number | null; defaultOrigin: number; defaultPisCst: string; defaultCofinsCst: string; /** Regime normal (CRT 3, Lucro Presumido or Real): CST of the ICMS of the items that send none. */ defaultIcmsCst?: NfeIcmsCst; /** CRT 3: ICMS, PIS and COFINS rates (%) of the items that send none; null while not informed. */ pICMS?: number | null; pPIS?: number | null; pCOFINS?: number | null;
  enabledAt: string | null;
  /** What the company still lacks to issue an NF-e (`state_registration`, `crt`, `address`...). */
  missing: NfeMissingField[];
  /** Only after a save: the SEFAZ cadastro says the IE just saved will be refused (a warning, never a block). */
  registrationWarning?: string | null;
  /** Can the company issue NF-e/NFC-e? Live with `?check=sefaz`; otherwise the last answer kept (`null` when never checked). */
  readiness?: NfeReadiness | null;
}
export type NfeReadinessStatus = "ready" | "ie_suggested" | "ie_choose" | "no_registration" | "not_enabled" | "not_credentialed" | "ie_mismatch" | "unavailable" | "sefaz_rejected" | "no_certificate" | "company_incomplete";
/** Can the company issue NF-e/NFC-e? Checked at the SEFAZ cadastro (`readiness` of `GET /companies/{id}/nfe-settings?check=sefaz`). */
export interface NfeReadiness { companyId: string; ready: boolean; status: NfeReadinessStatus; message: string; stateRegistration: string | null; suggestedStateRegistration: string | null; registrations: { stateRegistration: string; enabled: boolean }[]; /** With `sefaz_rejected`: what the SEFAZ answered. */ sefazCStat?: string | null; sefazReason?: string | null; missing: NfeMissingField[]; checkedAt: string | null }
export interface NfeSettingsInput { /** Left out, the IE the SEFAZ has for the CNPJ is used (when exactly one is enabled). */ stateRegistration?: string; /** Only to override: the CRT follows the tax regime of the company. */ crt?: 1 | 3 | 4; defaultSeries?: number; nfceDefaultSeries?: number; /** @deprecated Ignored by the API. */ nfceAutoOffline?: boolean; defaultNatOp?: string; defaultCsosn?: NfeCsosn; /** Simples credit rate (%), the one in the PGDAS; asked when the default CSOSN is 101. `null` clears it; left out, it stays. */ pCredSN?: number | null; /** Left out, each of the four IBS/CBS fields keeps its stored value; `null` clears a rate. */ ibsCbsSimples?: boolean; cAtivSN?: NfeCAtivSN; pIBSSN?: number | null; pCBSSN?: number | null; defaultOrigin?: number; /** CRT 3 only; left out, the stored value stays. */ defaultIcmsCst?: NfeIcmsCst; /** CRT 3 only, percent; `null` clears it, left out it stays. */ pICMS?: number | null; pPIS?: number | null; pCOFINS?: number | null }
export interface NfeListQuery extends PageParams { companyId?: string; status?: NfeStatus; /** NF-e when omitted. */ type?: NfeKind }
export interface NfeDownload { downloadUrl: string; expiresAt: string; fileName: string; mimeType: string }

const body = (data: unknown, method = "POST"): RequestInit => ({ method, body: JSON.stringify(data) });
const withKey = (data: unknown, idempotencyKey: string, method = "POST"): RequestInit => ({ ...body(data, method), headers: { "idempotency-key": idempotencyKey } });

/** Money as the API sends it: a number or a text like "12.50". */
type Money = string | number;
/** A warning of the preview: the API sends `{code, message}`; a plain text is accepted too. */
export type TaxPreviewWarning = { code: string; message: string } | string;
export interface TaxPreviewApproximate { federal: Money; state: Money; municipal: Money; total: Money; percent: Money; source: string; version: string }
export interface TaxPreviewItem { nItem: number; vProd: Money; icmsSn: { csosn: string; pCredSN?: Money | null; vCredICMSSN?: Money | null }; approximateTaxes: TaxPreviewApproximate | null; ibsCbs: Record<string, unknown> | null; vTotTrib?: Money | null; warnings: TaxPreviewWarning[] }
export interface TaxPreview { items: TaxPreviewItem[]; totals: { vProd: Money; vTotTrib?: Money | null; vTotTribPercent?: Money | null; vCredICMSSN?: Money | null; ibsCbs?: Record<string, unknown> | null }; warnings: TaxPreviewWarning[] }
/** The tax preview of a NF-e or NFC-e: nothing is numbered, sent or charged. */
export const calculateNfeTaxes = async (input: { type: NfeKind; companyId: string; items: NfeItemInput[]; recipient?: { indIeDest?: 1 | 2 | 9; state?: string } }, signal?: AbortSignal) => unwrap(await request<Envelope<TaxPreview>>("/invoices/calculate", { ...body(input), signal }));

/** The dry-run: nothing is numbered, sent or charged. A 422 carries `details` with the fields. */
/** `warnings` only informs (the MEI limit, for example): it never blocks the emission. */
export interface NfeValidation { valid: true; accessKeyPreview: string; warnings?: { code: string; message: string }[] }
export const validateNfe = async (input: NfeCreateInput, signal?: AbortSignal) => unwrap(await request<Envelope<NfeValidation>>("/invoices/validate", { ...body({ type: "nfe", ...input }), signal }));
/** The dry-run of a NFC-e: same answer, nothing is numbered, sent or charged. */
export const validateNfce = async (input: NfceCreateInput, signal?: AbortSignal) => unwrap(await request<Envelope<NfeValidation>>("/invoices/validate", { ...body({ type: "nfce", ...input }), signal }));
/** `idempotencyKey` is made once per form, so a double click never issues two notes. */
export const createNfe = async (input: NfeCreateInput, idempotencyKey: string) => unwrap(await request<Envelope<NfeAccepted>>("/invoices", withKey({ type: "nfe", ...input }, idempotencyKey)));
export const listNfe = async (params: NfeListQuery = {}, signal?: AbortSignal): Promise<Page<NfeDocument>> => toPage(await request<ListBody<NfeDocument>>(`/invoices${query({ type: "nfe", ...params })}`, { signal }));

/**
 * NF-e and NFC-e in one list: asks for both types (each with its own cursor, kept inside one) and
 * merges the page by creation date. Order is exact inside a page; across pages it is approximate.
 */
export async function listNfeAndNfce(params: NfeListQuery = {}, signal?: AbortSignal): Promise<Page<NfeDocument>> {
  type Cursors = { nfe?: string; nfce?: string };
  let cursors: Cursors = {};
  try { cursors = params.cursor ? (JSON.parse(params.cursor) as Cursors) : {}; } catch { cursors = {}; }
  const rest = { ...params, cursor: undefined, type: undefined };
  const limit = Math.max(1, Math.ceil((params.limit ?? 50) / 2));
  const kinds: NfeKind[] = (["nfe", "nfce"] as const).filter((kind) => !params.cursor || kind in cursors);
  const pages = await Promise.all(kinds.map((kind) => listNfe({ ...rest, limit, ...(cursors[kind] ? { cursor: cursors[kind] } : {}), type: kind }, signal)));
  const next: Cursors = {};
  pages.forEach((page, index) => { if (page.hasMore && page.nextCursor) next[kinds[index]] = page.nextCursor; });
  const items = pages.flatMap((page) => page.items).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const more = Object.keys(next).length > 0;
  return { items, hasMore: more, nextCursor: more ? JSON.stringify(next) : null };
}
export const getNfe = async (id: string, signal?: AbortSignal) => unwrap(await request<Envelope<NfeDocument>>(`/invoices/${idPath(id)}`, { signal }));
/** Issues a NFC-e (consumer sale). `idempotencyKey` is made once per form, like the NF-e. */
export const createNfce = async (input: NfceCreateInput, idempotencyKey: string) => unwrap(await request<Envelope<NfeAccepted>>("/invoices", withKey({ type: "nfce", ...input }, idempotencyKey)));
/** Asks the SEFAZ about a note that is waiting (`reconciliation_required`, `manual_review`). */
export const syncNfe = async (id: string) => unwrap(await request<Envelope<NfeDocument>>(`/invoices/${idPath(id)}/sync`, body({})));
export const cancelNfe = async (id: string, justification: string, substituteAccessKey?: string) =>
  unwrap(await request<Envelope<NfeDocument>>(`/invoices/${idPath(id)}/cancel`, body(substituteAccessKey ? { justification, substituteAccessKey } : { justification })));
export const correctNfe = async (id: string, correction: string) => unwrap(await request<Envelope<NfeFiscalEvent>>(`/invoices/${idPath(id)}/corrections`, body({ correction })));
export const discardNfe = async (id: string) => unwrap(await request<Envelope<NfeDocument>>(`/invoices/${idPath(id)}/discard`, body({})));
/** Sends a rejected note again with the same number (the same body as a new one). */
export const resubmitNfe = async (id: string, input: NfeCreateInput | NfceCreateInput, idempotencyKey: string) => unwrap(await request<Envelope<NfeAccepted>>(`/invoices/${idPath(id)}`, withKey(input, idempotencyKey, "PUT")));
export const listNfeEvents = async (id: string, signal?: AbortSignal) => unwrap(await request<Envelope<NfeTimelineEntry[]>>(`/invoices/${idPath(id)}/events`, { signal }));
/** The file itself (the API serves the authorized XML and the DANFE); for a link that expires use `nfeDownloadUrl`. */
export const nfeFile = (id: string, kind: "xml" | "pdf", layout?: "80mm" | "a4") => request<Blob>(`/invoices/${idPath(id)}/${kind}${layout ? query({ layout }) : ""}`, {}, true);
export const nfeDownloadUrl = async (id: string, format: "pdf" | "xml") => unwrap(await request<Envelope<NfeDownload>>(`/invoices/${idPath(id)}/download-url`, body({ format })));
export const listInutilizations = async (params: PageParams & { companyId?: string } = {}, signal?: AbortSignal): Promise<Page<NfeInutilization>> => toPage(await request<ListBody<NfeInutilization>>(`/invoices/inutilizations${query({ type: "nfe", ...params })}`, { signal }));
export const createInutilization = async (input: { companyId: string; series: number; start: number; end: number; justification: string }, idempotencyKey: string) => unwrap(await request<Envelope<NfeInutilization>>("/invoices/inutilizations", withKey({ type: "nfe", ...input }, idempotencyKey)));
export const listNumberGaps = async (companyId?: string, signal?: AbortSignal, type: NfeKind = "nfe") => unwrap(await request<Envelope<NfeNumberGap[]>>(`/invoices/number-gaps${query({ type, companyId })}`, { signal }));
/** With `check`, the SEFAZ cadastro is asked now and `readiness` is the live answer. */
export const getNfeSettings = async (companyId: string, signal?: AbortSignal, check = false) => unwrap(await request<Envelope<NfeSettings>>(`/companies/${idPath(companyId)}/nfe-settings${check ? "?check=sefaz" : ""}`, { signal }));
export const updateNfeSettings = async (companyId: string, input: NfeSettingsInput) => unwrap(await request<Envelope<NfeSettings>>(`/companies/${idPath(companyId)}/nfe-settings`, body(input, "PUT")));
/** The numbering of one NF-e (55) or NFC-e (65) series of a company. */
export interface NfeSequence { model: 55 | 65; type: "nfe" | "nfce"; series: number; /** Last number used: emitted, reserved by an attempt or inutilized (0 = none). */ lastNumber: number; nextNumber: number; isDefault: boolean }
/** The cash closing of the register: the NFC-e of one company on one day (São Paulo). Money as "123.45". */
export interface NfceCashClosing {
  companyId: string; date: string; generatedAt: string;
  sold: { count: number; total: string }; offline: { count: number; total: string };
  byMeans: { tPag: string; count: number; amount: string }[];
  change: string; cashInDrawer: string;
  cancelled: { count: number; total: string }; pending: { count: number; total: string };
  notIssued: number; firstNumber: number | null; lastNumber: number | null;
}
export const getNfceCashClosing = async (companyId: string, date: string, signal?: AbortSignal) => unwrap(await request<Envelope<NfceCashClosing>>(`/companies/${idPath(companyId)}/nfce-cash-closing?date=${encodeURIComponent(date)}`, { signal }));
/** One line of the checklist before NF-e and NFC-e production. */
export type ProductionReadinessItemId = "platform_switch" | "account_released" | "live_company" | "live_company_data" | "certificate" | "state_registration" | "nfe_authorized" | "nfe_cancelled" | "nfe_corrected" | "nfce_authorized" | "nfce_cancelled" | "numbers_voided" | "nfce_qr_code";
export interface ProductionReadinessItem { id: ProductionReadinessItemId; status: "ok" | "pending" | "manual"; model: 55 | 65 | null; optional?: boolean; details?: { missing?: string[]; status?: string | null; uf?: string; since?: string } }
export interface ProductionReadiness { nfeReady: boolean; nfceReady: boolean; items: ProductionReadinessItem[] }
/** What is done and what is missing before the company can issue NF-e and NFC-e in production. Reads only. */
export const getProductionReadiness = async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<ProductionReadiness>>(`/companies/${idPath(companyId)}/nfe-production-readiness`, { signal }));
export const listNfeSequences = async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<NfeSequence[]>>(`/companies/${idPath(companyId)}/nfe-sequences`, { signal }));
/** Moves the next number of a series forward; a number already used answers 422 NFE_NUMBER_BELOW_CURRENT (`details[0].minimum`). */
export const setNfeNextNumber = async (companyId: string, model: 55 | 65, series: number, nextNumber: number) => unwrap(await request<Envelope<NfeSequence>>(`/companies/${idPath(companyId)}/nfe-sequences/${model}/${series}`, body({ nextNumber }, "PUT")));

/** Waiting for the SEFAZ or for RGNotas: the detail page keeps looking while the note is in one of these. */
export const NFE_PENDING: readonly NfeStatus[] = ["queued", "contingency_pending", "processing", "retry_pending", "reconciliation_required", "cancelling"];
export const isNfePending = (status: NfeStatus) => NFE_PENDING.includes(status);

/** What each action needs. The API checks again; this only keeps the buttons honest. */
export const nfeActions = (doc: Pick<NfeDocument, "status" | "documentsReady"> & { type?: NfeKind; finNfe?: number }, can: (permission: string) => boolean) => {
  const manage = can("nfe.documents.manage");
  const issue = can("nfe.documents.issue");
  return {
    sync: manage && (doc.status === "reconciliation_required" || doc.status === "manual_review"),
    cancel: manage && doc.status === "authorized",
    // The NFC-e has no correction letter.
    correct: manage && doc.status === "authorized" && doc.type !== "nfce",
    resubmit: issue && doc.status === "rejected",
    // "Copy": a new note with the same content, to review and issue (any note that was typed once).
    copy: issue,
    // "Devolver": an NF-e de entrada that refers to this authorized sale, an NF-e or a NFC-e sold at the counter (not to another devolução or complement).
    returnGoods: issue && doc.status === "authorized" && (doc.type === "nfce" || (doc.finNfe ?? 1) === 1),
    // "Complementar": a new NF-e that adds what was missing to an authorized NF-e (the NFC-e has none).
    complement: issue && doc.status === "authorized" && doc.type !== "nfce" && (doc.finNfe ?? 1) === 1,
    // Only an authorized note whose files are ready can be e-mailed again.
    resendEmail: issue && doc.status === "authorized" && doc.documentsReady,
    // The same link the e-mail carries, sent by WhatsApp: the consumer needs no e-mail.
    shareWhatsApp: issue && doc.status === "authorized" && doc.documentsReady,
    // "Cobrar com Pix": an authorized note (an NFC-e issued off-line is valid too).
    chargePix: issue && (doc.status === "authorized" || doc.status === "contingency_pending"),
    discard: manage && doc.status === "rejected",
    // An off-line NFC-e is already with the consumer: its XML and DANFCE exist before the SEFAZ answers.
    download: doc.documentsReady || doc.status === "contingency_pending",
  };
};

export const JUSTIFICATION_MIN = 15;
export const JUSTIFICATION_MAX = 255;
export const CORRECTION_MAX = 1000;
export const nfeTaxIdDigits = (value: string) => value.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
