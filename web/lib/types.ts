// Base types
export type MessageStatus = "queued" | "sent" | "delivered" | "read" | "failed";
export type TemplateStatus = "draft" | "pending" | "approved" | "rejected";
export type KeyScope = "full_access" | "invoices_issue" | "invoices_view" | "invoices_read_write";
export type KeyEnvironment = "live" | "test";
export type MessageType = "text" | "template" | "image" | "document";
export type ChannelSlug = "whatsapp" | "sms" | "telegram";
export type ConnectionStatus = "pending" | "active" | "suspended" | "disconnected";
export type PhoneStatus = "pending" | "verified" | "registered";
export type QualityRating = "GREEN" | "YELLOW" | "RED" | "NA";
export type MemberRole = "Owner" | "Admin" | "Developer" | "Billing";
/** `free` is the internal "no plan" placeholder. */
/** "free", "self-hosted" or a paid plan of the catalog (Admin → Planos). */
export type PlanSlug = string;
export type CreditTransactionType = "purchase" | "message_sent" | "refund" | "adjustment" | "bonus";
export type CreditSource = "avulso" | "subscription" | "bonus";

// Auth types
export interface User {
  id: string;
  email: string;
  name: string;
  tenantId: string;
  createdAt: string;
}

// API Key types
export interface CreateApiKeyInput {
  name: string;
  environment: KeyEnvironment;
  scope: KeyScope;
  expiresAt?: string;
}

export interface ApiKey {
  id: string;
  name: string;
  environment: KeyEnvironment;
  scope: KeyScope;
  keyPrefix: string;
  lastUsedAt?: string;
  expiresAt?: string;
  createdAt: string;
}

export interface ApiKeyCreated {
  apiKey: {
    id: string;
    tenantId: string;
    name: string;
    environment: string;
    keyPrefix: string;
    scope: string;
    lastUsedAt: string | null;
    expiresAt: string | null;
    createdAt: string;
  };
  plaintext: string; // only returned on creation
}

// Plan types
export interface Plan {
  id: string;
  slug: PlanSlug;
  name: string;
  monthlyPriceCents: number;
  creditUnitPriceCents: number;
  throughputRps: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

// Credit types
export interface CreditBalance {
  tenantId: string;
  balance: number;
  planRemaining?: number;
  avulsoBalance?: number;
  hardLimit: number | null;
}

export interface CreditTransaction {
  id: string;
  tenantId: string;
  amount: number;
  type: CreditTransactionType;
  description: string;
  stripeSessionId: string | null;
  metadata: Record<string, unknown> | null;
  amountBrlCents: number | null;
  unitPriceCentsApplied: number | null;
  planIdSnapshot: string | null;
  source: CreditSource | null;
  channelSlug: ChannelSlug | null;
  createdAt: string;
}

// Connection types
export type ConnectionType = "meta_cloud" | "meta_business_app_coexistence";

export interface MetaConnection {
  id: string;
  tenantId: string;
  wabaId: string;
  wabaName?: string;
  phoneNumberId?: string;
  displayPhoneNumber?: string;
  businessName?: string;
  status: ConnectionStatus;
  connectionType: ConnectionType;
  createdAt: string;
  updatedAt: string;
}

export interface AvailablePhone {
  id: string;
  displayPhoneNumber: string;
  verifiedName?: string;
}

export interface MetaConfig {
  appId: string;
  configId: string;
  graphApiVersion: string;
  embeddedSignupVersion: number;
}

export interface MetaCompleteResponse {
  connection: MetaConnection;
  availablePhones: AvailablePhone[];
}

export interface CoexistenceAttempt {
  attemptId: string;
  expiresAt: string;
  appId: string;
  configId: string;
  graphApiVersion: string;
  embeddedSignupVersion: number;
}

export const CONNECTION_TYPES = [
  {
    value: "meta_cloud",
    label: "WhatsApp Cloud API",
    description: "Connect a WhatsApp account through the official Meta API.",
  },
  {
    value: "meta_business_app_coexistence",
    label: "Existing WhatsApp Business",
    description:
      "Use your current WhatsApp Business number with the API simultaneously.",
  },
] as const;

export type ConnectMetaScreenState =
  | "idle"
  | "loading_config"
  | "starting_coexistence"
  | "meta_dialog_open"
  | "waiting_meta_finish"
  | "completing"
  | "selecting_phone"
  | "connected"
  | "cancelled"
  | "error";

// Legacy alias for backwards compatibility with existing consumers
export type Connection = MetaConnection;

// Phone types
export interface Phone {
  id: string;
  connectionId: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  countryCode?: string;
  status: PhoneStatus;
  verified: boolean;
  qualityRating?: QualityRating;
  createdAt: string;
  updatedAt: string;
}

// Template types
export interface Template {
  id: string;
  name: string;
  category: string;
  language: string;
  status: TemplateStatus;
  metaTemplateId?: string;
  bodyText: string;
  footerText?: string;
  createdAt: string;
}

export interface CreateTemplateInput {
  connectionId?: string;
  name: string;
  category: string;
  language: string;
  bodyText: string;
  footerText?: string;
}

export interface UpdateTemplateInput {
  bodyText?: string;
  footerText?: string;
}

// Message types
export interface Message {
  id: string;
  toPhone: string;
  messageType: MessageType;
  channelSlug: ChannelSlug;
  status: MessageStatus;
  metaMessageId?: string;
  content?: Record<string, unknown>;
  creditsUsed: number;
  queuedAt?: string;
  sentAt?: string;
  deliveredAt?: string;
  readAt?: string;
  createdAt: string;
}

export interface SendMessageInput {
  connectionId: string;
  to: string;
  type: MessageType;
  content: Record<string, unknown>;
}

// Webhook types. Same list as the API (docs/openapi/openapi.json, WebhookEventType); a test checks it.
// Labels and descriptions live in messages/*.json under Webhooks.events.
export const WEBHOOK_EVENT_OPTIONS = [
  { value: "nfse.invoice.authorized", group: "nfse" },
  { value: "nfse.invoice.rejected", group: "nfse" },
  { value: "nfse.invoice.failed", group: "nfse" },
  { value: "nfse.invoice.reconciliation_required", group: "nfse" },
  { value: "nfse.invoice.manual_review", group: "nfse" },
  { value: "nfse.invoice.documents_ready", group: "nfse" },
  { value: "nfse.invoice.email_sent", group: "nfse" },
  { value: "nfse.invoice.email_failed", group: "nfse" },
  { value: "nfse.invoice.fiscal_discrepancy", group: "nfse" },
  { value: "nfse.invoice.cancelled", group: "nfse" },
  { value: "nfse.invoice.cancellation_rejected", group: "nfse" },
  { value: "nfse.invoice.taker_rejected", group: "nfse" },
  { value: "nfe.document.authorized", group: "nfe" },
  { value: "nfe.document.rejected", group: "nfe" },
  { value: "nfe.document.denied", group: "nfe" },
  { value: "nfe.document.failed", group: "nfe" },
  { value: "nfe.document.reconciliation_required", group: "nfe" },
  { value: "nfe.document.manual_review", group: "nfe" },
  { value: "nfe.document.documents_ready", group: "nfe" },
  { value: "nfe.document.email_sent", group: "nfe" },
  { value: "nfe.document.email_failed", group: "nfe" },
  { value: "nfe.document.cancelled", group: "nfe" },
  { value: "nfe.document.cancellation_rejected", group: "nfe" },
  { value: "nfe.document.corrected", group: "nfe" },
  { value: "nfe.inutilization.completed", group: "nfe" },
  { value: "nfe.inutilization.rejected", group: "nfe" },
  { value: "nfe.contingency.entered", group: "nfe" },
  { value: "nfe.contingency.exited", group: "nfe" },
  { value: "nfce.document.authorized", group: "nfce" },
  { value: "nfce.document.rejected", group: "nfce" },
  { value: "nfce.document.denied", group: "nfce" },
  { value: "nfce.document.failed", group: "nfce" },
  { value: "nfce.document.reconciliation_required", group: "nfce" },
  { value: "nfce.document.manual_review", group: "nfce" },
  { value: "nfce.document.documents_ready", group: "nfce" },
  { value: "nfce.document.email_sent", group: "nfce" },
  { value: "nfce.document.email_failed", group: "nfce" },
  { value: "nfce.document.cancelled", group: "nfce" },
  { value: "nfce.document.cancellation_rejected", group: "nfce" },
  { value: "nfce.inutilization.completed", group: "nfce" },
  { value: "nfce.inutilization.rejected", group: "nfce" },
  { value: "nfce.contingency.deadline_near", group: "nfce" },
] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENT_OPTIONS)[number]["value"];

export interface WebhookEndpoint {
  id: string;
  url: string;
  events: WebhookEvent[];
  secret?: string; // only returned on creation
  active: boolean;
  createdAt: string;
}

export interface CreateWebhookInput {
  url: string;
  events: string[];
}

export interface WebhookDelivery {
  id: string;
  tenantId: string;
  webhookConfigId: string;
  /** The invoice the event is about; null for events like the test event. */
  invoiceId?: string | null;
  eventType: string;
  environment: KeyEnvironment;
  url: string;
  statusCode?: number;
  responseBody?: string;
  errorMessage?: string | null;
  status: "pending" | "sent" | "delayed" | "failed" | "manual_retry";
  durationMs?: number;
  retryCount: number;
  nextRetryAt?: string | null;
  lastError?: string | null;
  createdAt: string;
}

export type WebhookDeliveriesQuery = {
  hours?: number; // default: 24
  limit?: number; // default: 50
  cursor?: string;
  environment?: "live" | "test"; // default: "live"
  invoice_id?: string;
  event_type?: string;
  status?: WebhookDelivery["status"];
};

export interface DeliveryStats {
  total: number;
  sent: number;
  failed: number;
  pending: number;
  delayed: number;
}

export interface WebhookPayload {
  id: string;
  type: string;
  environment: KeyEnvironment;
  createdAt: string;
  data: {
    messageId: string;
    toPhone: string;
    status: MessageStatus;
    deliveredAt?: string;
    channelSlug: ChannelSlug;
    creditsUsed: number;
  };
}

// Dashboard mock types (for UI only)
export interface AnalyticsBar {
  day: string;
  delivered: number;
  failed: number;
}

export interface Step {
  n: string;
  title: string;
  desc: string;
  done: boolean;
  stateLabel: string;
}

export interface Toggle {
  label: string;
  desc: string;
  enabled: boolean;
}

export interface Member {
  name: string;
  email: string;
  role: MemberRole;
  lastSeen: string;
}

// ── Company types ────────────────────────────────────────────────────────────

export type SetupGap = "municipality_code" | "certificate";
export type CompanyStatus = "pending_setup" | "ready" | "blocked";
export type TaxRegime = "MEI" | "Simples Nacional" | "Lucro Presumido" | "Lucro Real";
export type TaxRegimeKind = "MEI" | "SIMPLES_NACIONAL" | "LUCRO_PRESUMIDO" | "LUCRO_REAL" | "OUTRO_REGIME" | "UNKNOWN";
export type FiscalReviewStatus = "unreviewed" | "approved" | "rejected";
export interface CompanyFiscalProfile {
  id: string; tenantId: string; companyId: string; taxRegime: TaxRegimeKind;
  simpleNational: boolean; specialTaxRegime: string | null;
  ibsCbsRegularOption: boolean; ibsCbsRegularFrom: string | null;
  /** MEI/Simples without the regular option: the NFS-e declares the IBS/CBS classification from 2027. */
  ibsCbsSimplesDeclaration?: boolean;
  validFrom: string; validUntil: string | null; source: string;
  reviewStatus: FiscalReviewStatus; reviewedBy: string | null; reviewedAt: string | null; createdAt: string;
}
export interface FiscalProfileInput {
  taxRegime: TaxRegimeKind; simpleNational?: boolean; specialTaxRegime?: string | null;
  ibsCbsRegularOption?: boolean; ibsCbsRegularFrom?: string | null; ibsCbsSimplesDeclaration?: boolean; validFrom?: string; confirm?: boolean;
}
export type WithholdingTax = "irrf" | "pis" | "cofins" | "csll" | "inss";
export interface CompanyServiceTaxProfile {
  id: string; tenantId: string; companyId: string; name: string; serviceCode: string;
  municipalServiceCode: string | null; nbsCode: string | null; cst: string | null;
  classCode: string | null; operationIndicator: string | null;
  operationNature: "SERVICE" | "GOODS" | "MIXED" | "PARTNER_SALON";
  regimeApplicability: TaxRegimeKind[]; incidenceMunicipalityCode: string | null;
  issTaxation: "NORMAL" | "FIXED" | "EXEMPT" | null; issRate: string | null;
  issWithholdingDefault: boolean; withholdingPolicy: "UNKNOWN" | "NONE_CONFIRMED" | "CONFIGURED";
  withholdingRates: Partial<Record<WithholdingTax, string>>;
  effectiveFrom: string; effectiveUntil: string | null; classificationSource: string;
  reviewStatus: FiscalReviewStatus; catalogVersion: string | null; createdAt: string;
}
export type ServiceTaxProfileInput = Pick<CompanyServiceTaxProfile, "name" | "serviceCode" | "effectiveFrom"> & Partial<Omit<CompanyServiceTaxProfile, "id" | "tenantId" | "companyId" | "createdAt" | "reviewStatus">>;
export type CompanyEnvironment = "test" | "live";
export interface CompanyAddress {
  street?: string; number?: string; complement?: string; district?: string;
  city?: string; state?: string; zip?: string;
}
export type MunicipalityAgreementStatus = "not_checked" | "active" | "inactive" | "unknown" | "not_found";
export interface MunicipalityAgreement { status: MunicipalityAgreementStatus; checkedAt: string | null; agreementType: string | null }
export interface Company {
  id: string; tenantId: string; legalName: string; tradeName?: string;
  taxId: string; municipalReg?: string; /** Sends the municipal registration in the DPS. Off by default. */ sendMunicipalReg?: boolean; municipalityCode?: string; defaultServiceCode?: string;
  taxRegime: TaxRegime | null; simpleNational: boolean; specialRegime?: string;
  /** Simples Nacional only: effective total rate (%) of the DAS and, optionally, the ISS rate (%). */
  simplesRate?: string; simplesIssRate?: string;
  /** Date the company opened (YYYY-MM-DD); used for the proportional MEI limit in the first year. */
  openingDate?: string | null;
  environment: CompanyEnvironment; address: CompanyAddress;
  status: CompanyStatus; /** What is still missing before the company is ready, from the API. */ setupGaps?: SetupGap[];
  /** What the Sefin said about the company's municipality; only on the single-company read. */
  municipalityAgreement?: MunicipalityAgreement;
  createdAt: string; updatedAt: string;
}
export interface CreateCompanyInput {
  legalName: string; taxId: string; taxRegime: TaxRegime;
  tradeName?: string; municipalReg?: string; sendMunicipalReg?: boolean; municipalityCode: string; defaultServiceCode?: string;
  simpleNational?: boolean; specialRegime?: string;
  /** YYYY-MM-DD. */
  openingDate?: string;
  /** Required for Simples Nacional, ignored for MEI. */
  simplesRate?: string; simplesIssRate?: string;
  address?: CompanyAddress;
}
export type UpdateCompanyInput = Partial<Omit<CreateCompanyInput, "taxId" | "municipalReg" | "defaultServiceCode" | "simplesIssRate" | "address" | "openingDate">> & {
  /** `null` clears the date. */
  openingDate?: string | null;
  /** `null` clears the value; omit to keep it. */
  municipalReg?: string | null; defaultServiceCode?: string | null; simplesIssRate?: string | null; address?: CompanyAddress | null;
};
/** Fields the company form can send for both create and update. */
/** `taxId` only goes with a new company: the CNPJ of an existing one never changes. */
export type CompanyFormInput = UpdateCompanyInput & Pick<CreateCompanyInput, "legalName" | "municipalityCode"> & { taxId?: string };
export type CertificateStatus = "active" | "expired" | "revoked";
export interface Certificate {
  id: string; companyId: string; serialNumber: string; issuer: string;
  subject: string; fingerprint: string; validFrom: string; validUntil: string;
  status: CertificateStatus; createdAt: string;
}
export type InvoiceStatus = "queued" | "processing" | "authorized" | "rejected" | "retry_pending" | "reconciliation_required" | "manual_review" | "failed" | "cancelling" | "cancelled";
export type CancellationReasonCode = "issue_error" | "service_not_provided" | "other";
/** What the national portal says about an authorized invoice. */
export type PortalFlag = "taker_rejected" | "blocked";
/** The kind of note: service (NFS-e), goods (NF-e) or consumer sale (NFC-e). */
export type NoteType = "nfse" | "nfe" | "nfce";
export interface Invoice {
  /** Missing means NFS-e. */
  type?: NoteType;
  portalFlag?: PortalFlag | null;
  id: string; tenantId: string; companyId: string; externalId?: string | null; idempotencyKey?: string | null;
  accessKey?: string | null; nfseNumber?: number | null; status: InvoiceStatus;
  amount: number; customerName: string; customerTaxId: string;
  /** Unconditional discount applied to the amount. */
  discount?: number;
  /** Deduction from the ISS base declared by the issuer. */
  deduction?: number;
  serviceDescription: string; customerSnapshot: CreateInvoiceInput["customer"] | null;
  serviceSnapshot: Required<CreateInvoiceInput["service"]> & { purchaseOrder?: string; notes?: string; /** Unconditional discount (R$), when the note had one. */ discount?: number }; competenceDate: string;
  lastErrorCode?: string | null; lastErrorMessage?: string | null;
  authorizedAt?: string | null; scheduledFor?: string | null; createdAt: string; updatedAt: string;
  cancellationReason?: CancellationReasonCode | null; cancellationDescription?: string | null; cancelledAt?: string | null;
  /** Set when a cancellation was requested while the invoice was still being issued. */
  cancellationRequestedAt?: string | null;
  /** On a substitute: the invoice it replaces once the Receita authorizes it. */
  substitutesInvoiceId?: string | null; substitutionDescription?: string | null;
}
export type CreateInvoiceInput = ({ companyTaxId: string; companyId?: string } | { companyId: string; companyTaxId?: string }) & {
  externalId?: string;
  /** Omit it for an invoice without tomador. When sent, `taxId` (CPF or CNPJ) is required. */
  customer?: { taxId?: string; name?: string; email?: string; address?: { city?: string; state?: string; country?: string }; /** Present on an invoice issued through the API for a customer outside Brazil; `taxId` is then empty. */ foreign?: ForeignCustomer };
  /** Omit code/municipalityCode to inherit the company defaults (code falls back to 100901). The description is optional. */
  service: { description?: string; code?: string; municipalityCode?: string };
  amount: number; competenceDate: string;
  /** Customer purchase order printed on the invoice (DPS xPed, up to 60 characters). Changes no tax. */
  purchaseOrder?: string;
  /** Free text printed on the invoice as complementary information (DPS xInfComp, up to 2000 characters). Changes no tax. */
  notes?: string;
  /**
   * Deduction from the ISS base declared by the issuer, in BRL (> 0 and < amount, max 2 decimals), sent in the DPS as `vDedRed/vDR`.
   * The issuer is responsible for the declared value; RGNotas does not check whether the deduction is allowed.
   */
  deduction?: number;
  /** Email the invoice to customer.email once the documents are ready. */
  email?: boolean;
}
export interface InvoiceEvent {
  id: string; invoiceId: string; from: InvoiceStatus | null;
  to: InvoiceStatus; at: string; reason?: string | null;
  /** `portal` when the entry reports something the national portal registered. */
  source?: "portal" | null; portalEvent?: string | null;
}

// ── Billing types ─────────────────────────────────────────────────────────────

export interface BillingUsage {
  creditsUsed: number;
  creditsReserved: number;
  creditsRemaining: number;
  monthlyAllowance: number;
  dailyUsage: number;
  dailyLimit: number | null;
  activeCompanies: number;
  maxActiveCompanies: number;
  periodStart: string;
  periodEnd: string;
  avulsoBalance: number;
}

export interface PixSubscription {
  status: "pending" | "active";
  planSlug: string;
  /** Pix code to open the QR again while it is pending. */
  brCode: string | null;
  paymentLinkUrl: string | null;
  /** The waiting payment, followed by the Pix screen until it is confirmed. */
  paymentId?: string;
}

export interface PaymentRecord {
  id: string;
  kind: "plan" | "avulso";
  planSlug: string | null;
  cycle: "monthly" | "annual" | null;
  units: number | null;
  amountCents: number;
  provider: "woovi" | "stripe" | "pix_key" | "efi";
  paidAt: string | null;
}

export interface BillingSubscription {
  status: string; // "none" when there is no Stripe subscription
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  scheduledPlan: string | null;
  blocked: boolean;
  /** The account has a Stripe customer: only then the Stripe portal can open. */
  stripePortalAvailable: boolean;
  /** A live Stripe subscription: only then upgrade/downgrade can be scheduled through Stripe. */
  stripeSubscription: boolean;
  /** The account's Pix Automático contract: waiting for the payer to authorize, or active. */
  pixSubscription: PixSubscription | null;
  /** The plan was given at no charge; `complimentaryUntil` null means it has no end date. */
  complimentary: boolean;
  complimentaryUntil: string | null;
}

export interface BillingPlan {
  /** Ways to pay offered now; `pix_key` is a static QR the platform confirms. */
  /** `pix_monthly`: the monthly plan can be paid by Pix (Pix Automático); false when Efí charges the Pix. */
  paymentMethods: { pix: boolean; card: boolean; pix_key: boolean; pix_monthly?: boolean };
  slug: string;
  name: string;
  monthlyPriceCents: number;
  subscription: BillingSubscription;
  usage: BillingUsage;
}

export interface PlanQuote {
  slug: PlanSlug; name: string; description: string; monthlyAllowance: number; maxActiveCompanies: number;
  supportTier: "community" | "email" | "priority"; featured: boolean; basePriceCents: number;
  monthlyEquivalentCents: number; chargeTotalCents: number; currency: "BRL";
}
export type PlanTier = PlanQuote;
export const NFSE_WEBHOOK_EVENTS = WEBHOOK_EVENT_OPTIONS;
export type NfseWebhookEvent = WebhookEvent;

export interface CalculatedTaxAmount { base: string; rate?: string; amount: string }
export interface InvoiceCalculation {
  preEmission: true; status: "ready" | "blocked"; disclaimer: string; competenceDate: string;
  taxRegime: TaxRegimeKind | null;
  taxes: Partial<Record<"iss" | "cbs" | "ibsState" | "ibsCity" | "ibsTotal", CalculatedTaxAmount>>;
  withholdings: (CalculatedTaxAmount & { tax: string })[];
  netReceivableAmount: string | null; collectionWaived: boolean | null;
  warnings: { code: string; message: string; step: string }[];
  pendingFields: { field: string; reason: string }[];
  blocking: { code: string; message: string; step: string; category: string; retryable: boolean } | null;
}

export type ScheduleStatus = "active" | "paused" | "completed" | "cancelled";
export type ScheduleFrequency = "WEEKLY" | "BIWEEKLY" | "MONTHLY";
/** A scheduled (once) or recurring invoice. Dates are plain YYYY-MM-DD. */
export interface InvoiceSchedule {
  id: string;
  /** What each run issues. */
  type: "nfse" | "nfe";
  kind: "once" | "recurring";
  frequency: ScheduleFrequency | null;
  status: ScheduleStatus;
  pauseReason: "customer" | "failures" | null;
  companyId: string;
  anchorOn: string;
  nextRunOn: string | null;
  endsOn: string | null;
  attempts: number;
  lastRunOn: string | null;
  /** The invoice body each run issues. */
  invoice: Record<string, unknown>;
  /** Pix charge of each issued note, made once it is authorized; null when off. */
  pixCharge: SchedulePixCharge | null;
  createdAt: string;
}
export interface SchedulePixCharge { dueDays: number; sendEmail: boolean; remind: boolean }
export type ScheduleChargeStatus = "pending" | "created" | "skipped" | "failed";
export interface ScheduleRun {
  id: string;
  occurrenceOn: string;
  ranOn: string;
  attempt: number;
  outcome: "issued" | "failed";
  invoiceId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  /** The Pix charge of the issued note; null when the schedule has none. */
  chargeStatus: ScheduleChargeStatus | null;
  chargeError: string | null;
  createdAt: string;
}

/** A spreadsheet import: read in the background, reviewed by the user, then emitted in chunks. */
export type ImportStatus = "processing" | "ready" | "emitting" | "done" | "failed";
export type ImportRowStatus = "valid" | "invalid" | "queued" | "accepted" | "rejected";
export interface ImportCounters { total: number; valid: number; invalid: number; accepted: number; authorized: number; awaitingCredits: number; validAmount: number; awaitingAmount: number; failed: number; pending: number; authorizedAmount: number; pendingAmount: number; failedAmount: number }
export interface ImportJob { id: string; status: ImportStatus; fileName: string; companyId: string | null; errorCode: string | null; rowsExpected: number | null; unknownColumns: string[]; emitStartedAt: string | null; emitFinishedAt: string | null; createdAt: string; counters: ImportCounters }
export interface ImportRow { line: number; data: Record<string, unknown>; status: ImportRowStatus; errorCode: string | null; errorMessage: string | null; invoiceId: string | null }
export interface ImportStart { id: string; status: ImportStatus; duplicateOf: string | null }

/** A service the company bills often, saved to fill the new-invoice form in one click. */
export interface ServiceFavorite { id: string; companyId: string; label: string; description: string; serviceCode: string; amountCents: number | null; municipalityCode: string | null; createdAt: string }
/** A product saved on the server, to fill the items of an NF-e or NFC-e. */
export interface ProductFavorite { id: string; companyId: string; description: string; code: string; gtin: string | null; ncm: string; cest: string | null; cfop: string | null; unit: string; unitPrice: number; csosn: "102" | "101" | "400" | "500" | null; origin: number | null; /** Quantity on hand; null = not tracked. */ stockQuantity?: number | null; /** At or below it the stock is low. */ stockMin?: number | null; /** Unit cost (from the purchase XML, the spreadsheet or typed); null = unknown. */ costPrice?: number | null; createdAt: string }
/** One product on hand at the end of a day, valued at the unit cost saved today. */
export interface InventoryLine { productId: string; description: string; code: string; ncm: string; unit: string; quantity: number; unitCost: number | null; total: number | null }
/** The stock position of a day (the year-end inventory). */
export interface Inventory { date: string; asOf: string; lines: InventoryLine[]; totalValue: number; withoutCost: number; negative: number }
/** One change of the stock of a product. */
export interface StockMovement { id: string; kind: "sale" | "sale_reversal" | "purchase" | "adjustment"; quantity: number; balanceAfter: number; nfeDocumentId: string | null; note: string | null; createdAt: string }
export interface StockAdjustment { quantity: number | null; min?: number | null; note?: string }
export interface ProductFavoriteInput { description: string; code?: string; gtin?: string | null; ncm: string; cest?: string | null; cfop?: string | null; unit?: string; unitPrice: number; csosn?: "102" | "101" | "400" | "500" | null; origin?: number | null }
/** A column of the product spreadsheet, as the API names it in a row problem. */
export type ProductSheetColumn = "descricao" | "codigo" | "gtin" | "ncm" | "cest" | "cfop" | "unidade" | "preco" | "csosn" | "origem" | "custo";
export interface ProductImportRow { line: number; /** Purchase XML only: the file and the item of the note. */ source?: { file: string; item: number }; status: "created" | "updated" | "invalid" | "duplicate"; description: string | null; code: string | null; ncm: string | null; cfop: string | null; unit: string | null; unitPrice: number | null; /** Purchase XML with addToStock: quantity this item adds. */ stockAdd?: number; errors: Array<{ field: ProductSheetColumn; code: "required" | "invalid" | "too_long" }> }
/** The answer of a product spreadsheet: the preview (dryRun) or what was saved. */
export interface ProductImportResult { dryRun: boolean; totals: { rows: number; created: number; updated: number; invalid: number; duplicate: number }; existing: number; limit: number; overLimit: boolean; unknownColumns: string[]; rows: ProductImportRow[]; /** Purchase XML only. */ files?: PurchaseFile[] }
/** One purchase XML read for the catalog: the supplier, the note and whether it was bought by another CNPJ. */
export interface PurchaseFile { name: string; error: "unreadable" | "not_nfe" | null; issuerName: string | null; issuerTaxId: string | null; number: string | null; items: number; otherRecipient: boolean }
export interface ServiceFavoriteInput { label: string; description: string; serviceCode: string; amountCents?: number | null; municipalityCode?: string | null }

/** A customer (tomador) saved from an accepted invoice: the next invoice for the same document needs no name. */
/** Address of a saved customer, as the NF-e recipient needs it (`cityCode` is the IBGE code). */
export interface CustomerAddress { street: string; number: string; complement: string | null; district: string; zip: string; cityCode: string; city: string; state: string }
export interface SavedCustomer { taxId: string; name: string; email: string | null; address?: CustomerAddress | null; indIeDest?: 1 | 2 | 9 | null; stateRegistration?: string | null; lastUsedAt: string; createdAt: string; updatedAt: string }
/** Fields of a saved customer the person can correct; null clears one. */
export interface CustomerPatch { name?: string; email?: string | null; address?: CustomerAddress | null; indIeDest?: 1 | 2 | 9 | null; stateRegistration?: string | null }

/** One spreadsheet row of the customer import: what it became and, when invalid, why. */
export interface CustomerImportRow { line: number; status: "created" | "updated" | "invalid" | "duplicate"; taxId: string | null; name: string | null; email: string | null; hasAddress: boolean; errors: { field: string; code: "required" | "invalid" | "too_long" }[] }
export interface CustomerImportResult { dryRun: boolean; totals: { rows: number; created: number; updated: number; invalid: number; duplicate: number }; unknownColumns: string[]; rows: CustomerImportRow[] }

/** What the public CNPJ registry says about a company: enough to start a new customer. No email on purpose. */
export interface CustomerRegistryInfo { name: string; city: string | null; state: string | null }

/** A customer outside Brazil: its tax id (or why it has none) and the address abroad. It does not declare a service export. */
export interface ForeignCustomer { taxId?: string; noTaxIdReason?: "exempt" | "not_required"; country: string; postalCode: string; city: string; region: string; street: string; number: string; district: string; complement?: string }

/** A NF-e issued to the company's CNPJ, as the SEFAZ distributes it (Produtos → Notas de compra). */
/** "Devolver ao fornecedor": what the API read from the full XML of a purchase note. */
export interface PurchaseReturnDraft {
  accessKey: string;
  number: string;
  supplier: { taxId: string; name: string; indIeDest: "1" | "2" | "9"; stateRegistration: string; street: string; number: string; complement: string; district: string; zip: string; cityCode: string; city: string; state: string };
  /** Decimal text with a dot; `cfop` is empty when the purchase CFOP has no known devolução. */
  items: { code: string; description: string; ncm: string; purchaseCfop: string; cfop: string; unit: string; quantity: string; unitPrice: string; discount: string | null; freight: string | null; insurance: string | null; other: string | null }[];
  /** Amounts the devolução doesn't carry by itself (IPI, ICMS-ST) and CFOPs to choose. */
  warnings: ("ipi" | "icms_st" | "cfop_unknown")[];
}
export interface PurchaseNote { id: string; companyId: string; accessKey: string; nsu: string | null; issuerTaxId: string; issuerName: string; issuedAt: string | null; /** Decimal text, two places. */ totalAmount: string; status: "authorized" | "denied" | "cancelled"; /** The full XML is stored: the note can go into the products. */ hasFullXml: boolean; awarenessSentAt: string | null; /** The conclusive answer sent to the SEFAZ, once. */ manifestation: PurchaseNoteManifestation | null; manifestationAt: string | null; /** Only for `not_done`. */ manifestationReason: string | null; importedAt: string | null; stockAddedAt: string | null; /** Waiting in the queue of full XML requests since then. */ xmlRequestedAt: string | null; /** Why the last try of the queue did not bring the XML. */ xmlRequestError: string | null; createdAt: string }
/** Manifestação do destinatário: confirmed (210200), unknown (210220), not done (210240, with a reason). */
export type PurchaseNoteManifestation = "confirmed" | "unknown" | "not_done";
/** An event the SEFAZ distributed for a purchase note (cancelamento, carta de correção...). */
export interface PurchaseNoteEvent { id: string; accessKey: string; nsu: string | null; /** `tpEvento`, six digits. */ eventType: string; sequence: number; occurredAt: string | null; registeredAt: string | null; authorTaxId: string | null; authorOrgan: string | null; /** As the authority names it. */ description: string; /** Text of a correction letter or reason of a cancellation. */ detail: string | null; protocol: string | null; /** The full signed event is stored, not only its summary. */ full: boolean; createdAt: string }
export type PurchaseNoteSyncResult = "documents" | "empty" | "throttled" | "rejected" | "unavailable";
export interface PurchaseNoteSyncState { lastNsu: string; maxNsu: string; /** The SEFAZ asked to wait until this moment. */ nextAllowedAt: string | null; autoSync: boolean; /** Every new note goes into the queue of full XML requests. */ autoRequestXml: boolean; lastSyncedAt: string | null; lastResult: PurchaseNoteSyncResult | null; lastMessage: string | null }
export interface PurchaseNotePage { items: PurchaseNote[]; total: number; page: number; pageSize: number; sync: PurchaseNoteSyncState }
export interface PurchaseNoteSyncOutcome { state: PurchaseNoteSyncState; received: number; /** The one-hour wait of the SEFAZ was still on: nothing was asked. */ waited: boolean }

/** One line of the panel of events: an event of a note issued or received by the company. */
export interface FiscalEvent { id: string; source: "received" | "answer" | "issued_nfe" | "issued_nfse" | "received_nfse" | "received_cte"; direction: "received" | "issued"; model: "nfe" | "nfce" | "nfse" | "cte"; occurredAt: string | null; /** `tpEvento` for NF-e/NFC-e, the portal's name for NFS-e. */ eventType: string; description: string; status: "registered" | "pending" | "rejected"; documentId: string | null; documentNumber: string | null; accessKey: string | null; counterpartName: string | null; counterpartTaxId: string | null; detail: string | null; /** A received event whose XML is kept. */ eventXmlId: string | null }
export interface FiscalEventPage { items: FiscalEvent[]; total: number; page: number; pageSize: number }
export interface FiscalEventSummary { unanswered: number; deadlineSoon: number; receivedCancellations: number; rejectedIssued: number }
export interface FiscalEventFilter { from?: string; to?: string; direction?: FiscalEvent["direction"]; model?: FiscalEvent["model"]; status?: FiscalEvent["status"]; types?: string[]; q?: string; actionable?: boolean }

/** An NFS-e another provider issued to the company, as the national portal distributed it. */
export interface ReceivedNfse { id: string; accessKey: string; issuerTaxId: string; issuerName: string | null; number: string | null; issuedAt: string | null; amount: number | null; service: string | null; receivedAt: string; status: "active" | "cancelled"; events: Array<{ id: string; eventType: string; at: string }> }
export interface ReceivedNfsePage { items: ReceivedNfse[]; total: number; page: number; pageSize: number }
export interface ReceivedNfseFilter { from?: string; to?: string; q?: string }

/** A CT-e the Ambiente Nacional distributed to the company (freight). */
export interface FreightNote { id: string; accessKey: string; number: string; series: string; issuerTaxId: string; issuerName: string; issuedAt: string | null; /** Decimal text with a dot. */ amount: string; takerRole: "sender" | "shipper" | "receiver" | "recipient" | "other" | null; /** The company itself pays the freight. */ companyIsTaker: boolean; origin: string | null; destination: string | null; status: "authorized" | "cancelled"; events: Array<{ id: string; eventType: string; description: string; occurredAt: string | null }> }
export interface FreightSyncState { lastNsu: string; maxNsu: string; nextAllowedAt: string | null; autoSync: boolean; lastSyncedAt: string | null; lastResult: PurchaseNoteSyncResult | null; lastMessage: string | null }
export interface FreightNotePage { items: FreightNote[]; total: number; page: number; pageSize: number; sync: FreightSyncState }
export interface FreightFilter { from?: string; to?: string; takerOnly?: boolean }

/** Where one reading (NF-e or CT-e distribution) stands. */
export interface ReadingHealth { autoSync: boolean; lastSyncedAt: string | null; lastResult: PurchaseNoteSyncResult | null; lastMessage: string | null; nextAllowedAt: string | null; lastNsu: string; maxNsu: string }
/** Saúde da busca of one company. */
export interface FiscalEventsHealth {
  purchaseNotes: (ReadingHealth & { missingNsus: string[]; missingCount: number }) | null;
  freight: ReadingHealth | null;
  portal: { lastRunAt: string | null; nextRunAt: string | null; failures: number; lastError: string | null } | null;
  certificate: { validUntil: string; daysLeft: number } | null;
}
export interface RecoverNsuOutcome { nsu: string; result: "documents" | "empty" | "throttled" | "rejected"; kept: number; ignored: number; message?: string }
