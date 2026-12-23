import { idPath, query, request, toPage, unwrap, type Page, type PageParams } from "./api";

type Envelope<T> = { data: T };
type ListBody<T> = { data: T[]; pagination?: { limit?: number; hasMore?: boolean; nextCursor?: string | null } };

/** Types mirror api/src/modules/platform-admin/platform-admin.contract.ts (HTTP contract). */
export interface PlatformWindow { authorized: number; rejected: number; rejectionRate: number | null }
export interface PlatformWindows { today: PlatformWindow; d7: PlatformWindow; d30: PlatformWindow }
export interface PlatformRevenue { subscriptionCents: number; avulsoCents: number; totalCents: number }
/** Admin → Visão geral → Números do negócio (mirrors PlatformBusinessMetrics in the API). */
export interface PlatformBusinessMetrics {
  subscriptions: { mrrCents: number; paying: number; averageTicketCents: number | null; lapsedThisMonth: number; cancellingAtPeriodEnd: number };
  funnel: { days: number; signups: number; withCompany: number; withCertificate: number; withInvoice: number; paid: number };
  coupons: { days: number; redemptions: number; discountCents: number; top: { code: string; redemptions: number; discountCents: number }[] };
  /** Oldest first; `month` is YYYY-MM. */
  months: { month: string; signups: number; revenueCents: number; liveInvoices: number }[];
}

/** Admin → Comunicação (mirrors PlatformCommunicationSettings in the API). */
export interface PlatformCommunicationSettings {
  banner: { message: string | null; level: "info" | "warning"; until: string | null };
  maintenance: { enabled: boolean; message: string | null };
  updatedAt: string | null;
  updatedByEmail: string | null;
}
export const BROADCAST_SEGMENTS = ["all", "paying", "free", "plan_expiring"] as const;
export type BroadcastSegment = (typeof BROADCAST_SEGMENTS)[number];

export interface PlatformOverview {
  users: { total: number; new7d: number; new30d: number };
  invoices: { live: PlatformWindows; test: PlatformWindows };
  revenue: { d7: PlatformRevenue; d30: PlatformRevenue; stripeRecordedSince: string | null };
  adminGrants: { units7d: number; units30d: number };
}
export interface PlatformUserRow {
  id: string; email: string; name: string;
  /** Workspace the row's plan and balance come from; null when the user has none. */
  tenantId: string | null;
  createdAt: string; planSlug: string | null;
  liveInvoicesThisMonth: number; avulsoBalance: number; companiesCount: number; lastActivityAt: string | null;
  /** The workspace is suspended (blocked until reactivated). */
  suspended: boolean;
}
/** Narrows Admin → Usuários. Mirrors PLATFORM_USER_FILTERS of the API. */
export const PLATFORM_USER_FILTERS = ["paying", "free", "no_company", "no_certificate", "inactive_30d", "plan_expiring", "suspended"] as const;
export type PlatformUserFilter = (typeof PLATFORM_USER_FILTERS)[number];
export interface PlatformAccountNote { id: string; authorEmail: string; body: string; createdAt: string }
export interface PlatformWorkspace {
  tenantId: string; role: string; isOwn: boolean; plan: { slug: string; name: string } | null;
  /** Plan granted without a charge; null when the workspace has none (or it ended). */
  complimentary: { since: string; until: string | null } | null;
  usage: { included: number; authorized: number; reserved: number; periodEnd: string } | null;
  avulsoBalance: number;
  companies: { id: string; taxId: string; legalName: string; municipalityCode: string; environment: string; certificateValidUntil: string | null }[];
  recentInvoices: { id: string; status: string; amount: number; environment: string; lastErrorCode: string | null; createdAt: string }[];
  credits: { id: string; type: string; source: string | null; amount: number; description: string | null; createdAt: string }[];
  payments: { id: string; kind: string; provider: string; amountCents: number; status: string; paidAt: string | null }[];
  apiKeys: { id: string; name: string; keyPrefix: string; environment: string; lastUsedAt: string | null }[];
  mcpConnections: { id: string; clientName: string; lastUsedAt: string | null }[];
  /** Suspended in Admin → Usuários; null when the account is active. */
  suspension: { since: string; reason: string | null } | null;
  /** NF-e and NFC-e released in production for the account, or null. */
  nfeLiveEnabledAt?: string | null;
  /** Internal notes of the team, newest first; the account never sees them. */
  notes: PlatformAccountNote[];
}
export interface PlatformUserDetail {
  user: { id: string; email: string; name: string; emailVerifiedAt: string | null; createdAt: string; lastLoginAt: string | null; deletedAt?: string | null; twoFactorEnabledAt?: string | null };
  workspaces: PlatformWorkspace[];
}
export interface PlatformAttention {
  staleInvoices: { invoiceId: string; tenantId: string; userId: string; status: string; updatedAt: string }[];
  expiringCertificates: { companyId: string; tenantId: string; userId: string; taxId: string; validUntil: string }[];
  failingWebhooks: { tenantId: string; userId: string; failedCount24h: number; lastFailureAt: string }[];
  failedPayments: { tenantId: string; userId: string; source: "intent" | "subscription"; status: string; at: string }[];
}
export interface PlatformAuditEvent {
  id: string; actorEmail: string; action: "credit_grant" | "plan_grant" | "plan_grant_revoked" | "payment_settings_changed" | "deployment_mode_changed" | "plan_created" | "plan_updated" | "coupon_created" | "coupon_updated" | "card_billing_setup" | "user_viewed" | "account_suspended" | "account_reactivated" | "account_note" | "communication_changed" | "broadcast_sent" | "account_deleted" | "impersonation_started" | "impersonation_ended" | "nonpayment_hold" | "nonpayment_resend" | "nfe_access_changed" | "nfce_access_set" | "svc_forced_exit" | "two_factor_reset" | "receipt_resend" | "payment_refunded" | "nfe_live_released" | "nfe_live_revoked"; targetTenantId: string | null; targetUserId: string | null;
  reason: string | null; payload: Record<string, unknown>; success: boolean; createdAt: string;
}
/** A UF whose NF-e goes through the SVC right now. Mirrors `PlatformSvcState` of the API contract. */
export interface PlatformSvcState { uf: string; tpAmb: 1 | 2; authority: "SVCAN" | "SVCRS"; enteredAt: string | null; dhCont: string | null }
export interface CreditGrantResult { tenantId: string; amount: number; balance: number; replayed: boolean }
export interface CreditGrantBody { amount: number; reason: string; notifyUser: boolean }
export type SecretSource = "panel" | "env" | "none";
/** Mirrors `PlatformPaymentSettings` of the API contract. Secrets never come back, only their source. */
export type DeploymentMode = "cloud" | "self_hosted";
export interface PlatformPaymentSettings {
  /** The mode the API is running in now. */
  deploymentMode: DeploymentMode;
  /** Saved in the admin (wins over the .env); null: the .env decides. */
  deploymentModeSaved: DeploymentMode | null;
  deploymentModeEnv: DeploymentMode;
  /** The saved mode differs from the running one: the API and the worker are restarting. */
  deploymentModeRestarting: boolean;
  /** The saved mode the server could not start in (it kept the .env mode), with the .env keys it lacks. */
  deploymentModeBlocked: { mode: DeploymentMode; missing: string[] } | null;
  stripe: {
    enabled: boolean; enabledSource: "panel" | "env";
    secretKey: { source: SecretSource; last4: string | null; live: boolean };
    webhookSecret: { source: SecretSource };
    portalConfigurationId: string | null; webhookEndpointId: string | null;
  };
  woovi: {
    enabled: boolean; enabledSource: "panel" | "env";
    appId: { source: SecretSource; last4: string | null };
    webhookToken: { source: SecretSource };
  };
  /** Static Pix on the admin's own key (Nubank or any bank). `ready`: on and complete, customers see it. */
  pixKey: { enabled: boolean; ready: boolean; key: string | null; name: string | null; city: string | null };
  /** Efí Pix API: credentials never come back, only whether each one is saved. */
  efi: {
    enabled: boolean; ready: boolean; sandbox: boolean;
    clientId: { saved: boolean; last4: string | null };
    clientSecret: { saved: boolean }; certificate: { saved: boolean };
    pixKey: string | null; webhookToken: { saved: boolean };
  };
  /** Who charges the "Pix" checkout method. */
  pixProvider: "woovi" | "efi";
  /** Renewal invoice e-mails: days before the due date (largest first) and the grace after it. */
  renewalNotices: { enabled: boolean; days: number[]; graceDays: number; suspendDays: number };
  welcomeFreeNotes: number;
  checkoutDisplayName: string;
  updatedAt: string | null; updatedByEmail: string | null;
  webhookUrls: { stripe: string | null; woovi: string | null; efi: string | null };
}
/** Only the fields sent change; an empty string removes a value saved on the panel. */
export interface PaymentSettingsBody {
  stripeEnabled?: boolean; stripeSecretKey?: string; stripeWebhookSecret?: string; stripePortalConfigurationId?: string;
  wooviEnabled?: boolean; wooviAppId?: string; wooviWebhookToken?: string; checkoutDisplayName?: string;
  pixKeyEnabled?: boolean; pixKey?: string; pixKeyName?: string; pixKeyCity?: string;
  /** `efiCertificate`: the .p12 in base64. */
  efiEnabled?: boolean; efiSandbox?: boolean; efiClientId?: string; efiClientSecret?: string; efiCertificate?: string; efiPixKey?: string;
  pixProvider?: "woovi" | "efi";
  /** "7,1"; "0" = no notice before the due date; empty = default. */
  renewalNoticesEnabled?: boolean; renewalNoticeDays?: string; paymentGraceDays?: number; nonpaymentSuspendDays?: number; welcomeFreeNotes?: number;
}
/** A static Pix to the admin's key. Mirrors `PlatformPixKeyPayment` of the API contract. */
export interface PlatformPixKeyPayment {
  id: string; tenantId: string; userId: string; email: string | null;
  kind: "plan" | "avulso"; planSlug: string | null; cycle: "monthly" | "annual" | null; units: number | null;
  amountCents: number; txid: string; status: "pending" | "expired" | "paid" | "cancelled";
  createdAt: string; expiresAt: string | null; paidAt: string | null;
}
export interface StatementCredit { ref: string; date: string; amountCents: number; description: string }
export interface StatementReview {
  credits: number;
  matches: ({ paymentId: string; status: "matched"; byTxid: boolean; credit: StatementCredit } | { paymentId: string; status: "ambiguous"; credits: StatementCredit[] })[];
}
/** Whether Efí notifies our address for the saved Pix key. `url` never carries the token. */
export interface EfiCheckResult { url: string; tokenSaved: boolean; registered: boolean; registeredElsewhere: boolean; ready: boolean }
export interface StripeCheckResult {
  account: { id: string; name: string | null; live: boolean };
  plans: { slug: string; name: string; amountCents: number; ready: boolean }[];
  portalReady: boolean;
  webhook: { url: string | null; ready: boolean; status: string | null };
}
export interface WooviCheckResult {
  url: string;
  tokenSaved: boolean;
  events: { event: string; registered: boolean; active: boolean; error?: string }[];
  ready: boolean;
}
/** A paid plan of the catalog (Admin → Planos). */
export type PlanGrantSlug = string;
export interface PlanGrantResult { tenantId: string; plan: string; until: string | null; complimentary: boolean }
/** Where an unpaid plan stands (Admin → Inadimplência). */
export type PlatformNonpaymentStage = "grace" | "paused" | "warning" | "on_hold" | "suspended" | "overdue";
export interface PlatformNonpaymentAccount {
  tenantId: string; userId: string; email: string | null; plan: string | null; planName: string | null;
  paidUntil: string | null; daysLate: number; stage: PlatformNonpaymentStage;
  /** YYYY-MM-DD (São Paulo). */
  suspendDate: string | null; suspendedAt: string | null; holdUntil: string | null; amountCents: number | null;
}
export interface PlatformNonpayment { graceDays: number; suspendDays: number; accounts: PlatformNonpaymentAccount[]; totalAmountCents: number; truncated: boolean }
/** Longest "dar mais dias" at once (the API refuses more). */
export const NONPAYMENT_MAX_HOLD_DAYS = 60;

export interface PlatformBillingHealth {
  stripe: { lastEventAt: string | null; events24h: number };
  woovi: { lastPaidAt: string | null; paid24h: number; stuckCharges: { tenantId: string; userId: string; email: string | null; amountCents: number; expiresAt: string }[] };
  pastDueSubscriptions: number;
  endingGrants: { tenantId: string; userId: string; email: string | null; plan: string | null; until: string; ended: boolean }[];
}
export interface PlanGrantBody { planSlug: PlanGrantSlug; reason: string; until: string | null }

/** Mirrors `PlatformPlan` of the API contract: one plan of Admin → Planos with its subscribers. */
export interface PlatformPlan {
  slug: string; name: string; description: string;
  /** Null: a legacy plan without a price (off sale until one is set). */
  monthlyPriceCents: number | null; annualMonthlyCents: number | null; annualDiscountPercent: number;
  allowance: number; maxActiveCompanies: number; dailyLimit: number | null;
  supportTier: "community" | "email" | "priority";
  sellable: boolean; visibility: "public" | "unlisted"; featured: boolean; sortOrder: number; priceVersion: number;
  subscribers: { total: number; paying: number; complimentary: number };
}
export type PlatformPlanStripeStatus = "updated" | "not_configured" | "not_for_sale" | "failed" | "unchanged";
export interface PlatformPlanSaveResult { plan: PlatformPlan; stripe: PlatformPlanStripeStatus }
export interface PlanEditBody {
  name?: string; description?: string; monthlyPriceCents?: number; annualMonthlyCents?: number;
  allowance?: number; maxActiveCompanies?: number; dailyLimit?: number | null;
  supportTier?: PlatformPlan["supportTier"]; sellable?: boolean; visibility?: PlatformPlan["visibility"];
  featured?: boolean; sortOrder?: number;
}
export interface PlanCreateBody extends PlanEditBody { slug: string; name: string; monthlyPriceCents: number; annualMonthlyCents: number; allowance: number }

/** Mirrors `PlatformCoupon` of the API contract (Admin → Cupons). */
export interface PlatformCoupon {
  id: string; code: string; description: string | null;
  percentOff: number | null; amountOffCents: number | null;
  /** Empty: every plan. */
  planSlugs: string[]; cycles: "any" | "monthly" | "annual";
  maxRedemptions: number | null; expiresAt: string | null; active: boolean;
  redemptions: number; createdAt: string;
}
export interface CouponEditBody {
  description?: string | null; planSlugs?: string[]; cycles?: PlatformCoupon["cycles"];
  maxRedemptions?: number | null; expiresAt?: string | null; active?: boolean;
}
export interface CouponCreateBody extends CouponEditBody { code: string; percentOff?: number | null; amountOffCents?: number | null }

export type PlatformEmailStatus = "queued" | "sent" | "failed";
export interface PlatformEmail {
  emailId: string;
  kind: string;
  recipient: string;
  /** Never stored for login codes. */
  subject: string | null;
  status: PlatformEmailStatus;
  attempts: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Admin → Vendas. */
export type PlatformSalesGroup = "day" | "month";
export interface PlatformSalesReport {
  from: string; to: string; group: PlatformSalesGroup;
  totals: { count: number; amountCents: number; discountCents: number; reversedCount: number; reversedCents: number; accounts: number };
  series: Array<{ period: string; count: number; amountCents: number }>;
  byPlan: Array<{ kind: "plan" | "avulso"; planSlug: string | null; planName: string | null; cycle: string | null; count: number; units: number; amountCents: number }>;
  byProvider: Array<{ provider: string; count: number; amountCents: number }>;
  byCoupon: Array<{ code: string; count: number; amountCents: number; discountCents: number }>;
}
export interface PlatformSalesPayment { id: string; tenantId: string; email: string | null; kind: string; planSlug: string | null; cycle: string | null; units: number | null; provider: string; status: string; amountCents: number; discountCents: number; coupon: string | null; paidAt: string }

export type PaymentRefundResult = {
  paymentId: string;
  provider: string;
  amountCents: number;
  /** `processing`: on its way; `done`: returned; `manual`: a static Pix the admin returned in the bank. */
  refund: "processing" | "done" | "manual";
  unitsRevoked: number;
  unitsUnrecovered: number;
  planEnded: boolean;
  contractCancelled: boolean | null;
};

export type SystemCheckLevel = "ok" | "warning" | "error";
export type SystemCheckCode = "api" | "worker" | "same_build" | "migrations" | "outbox_stuck" | "outbox_dead" | "rtc" | "fiscal_portal" | "backup" | "disk" | "redis_memory" | "retention";
export type SystemBuild = { commit: string | null; latestMigration: string | null; host: string; startedAt: string };
export type SystemHeartbeat = SystemBuild & { role: "api" | "worker"; at: string };
export type PlatformSystemStatus = {
  checkedAt: string;
  level: SystemCheckLevel;
  api: SystemHeartbeat | null;
  worker: SystemHeartbeat | null;
  self: SystemBuild;
  appliedMigration: string | null;
  checks: { code: SystemCheckCode; level: SystemCheckLevel; detail?: string }[];
  resources: {
    databaseBytes: number | null;
    largestTables: { table: string; bytes: number }[];
    redisUsedBytes: number | null;
    redisMaxBytes: number | null;
    diskTotalBytes: number | null;
    diskFreeBytes: number | null;
    retentionEnabled: boolean;
    retentionLastRun: string | null;
  };
};

export const platformAdmin = {
  /** Admin → Cupons: every coupon, newest first, with how many accounts used it. */
  coupons: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformCoupon[]>>("/platform/coupons", { signal })),
  createCoupon: async (body: CouponCreateBody) =>
    unwrap(await request<Envelope<PlatformCoupon>>("/platform/coupons", { method: "POST", body: JSON.stringify(body) })),
  /** The discount itself never changes; switch the coupon off and make a new one instead. */
  updateCoupon: async (id: string, body: CouponEditBody) =>
    unwrap(await request<Envelope<PlatformCoupon>>(`/platform/coupons/${idPath(id)}`, { method: "PUT", body: JSON.stringify(body) })),
  /** Admin → Planos: every paid plan with its subscribers. */
  plans: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformPlan[]>>("/platform/plans", { signal })),
  /** New prices apply to new purchases; current subscribers keep theirs. */
  updatePlan: async (slug: string, body: PlanEditBody) =>
    unwrap(await request<Envelope<PlatformPlanSaveResult>>(`/platform/plans/${idPath(slug)}`, { method: "PUT", body: JSON.stringify(body) })),
  createPlan: async (body: PlanCreateBody) =>
    unwrap(await request<Envelope<PlatformPlanSaveResult>>("/platform/plans", { method: "POST", body: JSON.stringify(body) })),
  overview: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformOverview>>("/platform/overview", { signal })),
  communication: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformCommunicationSettings>>("/platform/communication", { signal })),
  saveCommunication: async (body: { banner?: { message: string | null; level: "info" | "warning"; until: string | null }; maintenance?: { enabled: boolean; message: string | null } }) =>
    unwrap(await request<Envelope<PlatformCommunicationSettings>>("/platform/communication", { method: "PUT", body: JSON.stringify(body) })),
  broadcastPreview: async (segment: BroadcastSegment) =>
    unwrap(await request<Envelope<{ recipients: number; tooMany: boolean }>>("/platform/communication/broadcast/preview", { method: "POST", body: JSON.stringify({ segment }) })),
  broadcast: async (body: { segment: BroadcastSegment; subject: string; body: string; expectedRecipients: number }) =>
    unwrap(await request<Envelope<{ sent: number }>>("/platform/communication/broadcast", { method: "POST", body: JSON.stringify(body) })),
  businessMetrics: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformBusinessMetrics>>("/platform/overview/business", { signal })),
  users: async (params: PageParams & { search?: string; filter?: PlatformUserFilter } = {}, signal?: AbortSignal): Promise<Page<PlatformUserRow>> =>
    toPage(await request<ListBody<PlatformUserRow>>(`/platform/users${query(params)}`, { signal })),
  user: async (id: string, signal?: AbortSignal) => unwrap(await request<Envelope<PlatformUserDetail>>(`/platform/users/${idPath(id)}`, { signal })),
  attention: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformAttention>>("/platform/attention", { signal })),
  audit: async (params: PageParams = {}, signal?: AbortSignal): Promise<Page<PlatformAuditEvent>> =>
    toPage(await request<ListBody<PlatformAuditEvent>>(`/platform/audit${query(params)}`, { signal })),
  grantCredits: async (tenantId: string, body: CreditGrantBody, idempotencyKey: string) =>
    unwrap(await request<Envelope<CreditGrantResult>>(`/platform/tenants/${idPath(tenantId)}/credit-grants`, {
      method: "POST", body: JSON.stringify(body), headers: { "idempotency-key": idempotencyKey },
    })),
  /** Paid plan without a charge (owner, partners). The reason is kept in the audit trail. */
  grantPlan: async (tenantId: string, body: PlanGrantBody) =>
    unwrap(await request<Envelope<PlanGrantResult>>(`/platform/tenants/${idPath(tenantId)}/plan-grant`, { method: "POST", body: JSON.stringify(body) })),
  /** Ends the grant: the workspace goes back to the Free plan. */
  revokePlan: async (tenantId: string, body: { reason: string }) =>
    unwrap(await request<Envelope<PlanGrantResult>>(`/platform/tenants/${idPath(tenantId)}/plan-grant/revoke`, { method: "POST", body: JSON.stringify(body) })),
  /** Pushes the end of a plan given at no charge (from today when it already ended). */
  extendPlan: async (tenantId: string, body: { reason: string; days: number }) =>
    unwrap(await request<Envelope<PlanGrantResult>>(`/platform/tenants/${idPath(tenantId)}/plan-grant/extend`, { method: "POST", body: JSON.stringify(body) })),
  /** Blocks the account (dashboard, API keys, MCP, schedules) until it is reactivated. */
  suspendAccount: async (tenantId: string, body: { reason: string }) =>
    unwrap(await request<Envelope<{ suspendedAt: string; reason: string | null }>>(`/platform/tenants/${idPath(tenantId)}/suspend`, { method: "POST", body: JSON.stringify(body) })),
  reactivateAccount: async (tenantId: string, body: { reason: string }) =>
    unwrap(await request<Envelope<{ suspendedAt: null }>>(`/platform/tenants/${idPath(tenantId)}/reactivate`, { method: "POST", body: JSON.stringify(body) })),
  /** Turns NF-e and NFC-e production on or off for the account (also needs the platform switch). */
  setNfeLive: async (tenantId: string, body: { enabled: boolean; reason: string }) =>
    unwrap(await request<Envelope<{ nfeLiveEnabledAt: string | null }>>(`/platform/tenants/${idPath(tenantId)}/nfe-live`, { method: "POST", body: JSON.stringify(body) })),
  /** "Ver como o cliente": opens the customer's dashboard read-only for 30 minutes (cookie set by the API). */
  impersonate: async (userId: string, body: { tenantId: string; reason: string }) =>
    unwrap(await request<Envelope<{ expiresAt: string }>>(`/platform/users/${idPath(userId)}/impersonate`, { method: "POST", body: JSON.stringify(body) })),
  /** "Excluir conta (LGPD)": erases the person's data and closes their account for good. */
  deleteAccount: async (userId: string, body: { reason: string; confirmEmail: string }) =>
    unwrap(await request<Envelope<AccountDeletionResult>>(`/platform/users/${idPath(userId)}/delete`, { method: "POST", body: JSON.stringify(body) })),
  /** "Remover verificação em duas etapas": the person lost the authenticator app and the recovery codes. */
  resetTwoFactor: async (userId: string, body: { reason: string }) =>
    unwrap(await request<Envelope<{ removed: boolean }>>(`/platform/users/${idPath(userId)}/two-factor/reset`, { method: "POST", body: JSON.stringify(body) })),
  /** An internal note about the account (kept in the audit trail, never shown to it). */
  addAccountNote: async (tenantId: string, body: { body: string }) =>
    unwrap(await request<Envelope<PlatformAccountNote>>(`/platform/tenants/${idPath(tenantId)}/notes`, { method: "POST", body: JSON.stringify(body) })),
  nonpayment: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformNonpayment>>("/platform/nonpayment", { signal })),
  /** "Dar mais dias": no notice or suspension until then; a suspension for nonpayment is lifted. */
  holdNonpayment: async (tenantId: string, body: { reason: string; days: number }) =>
    unwrap(await request<Envelope<{ tenantId: string; holdUntil: string; reactivated: boolean }>>(`/platform/tenants/${idPath(tenantId)}/nonpayment/hold`, { method: "POST", body: JSON.stringify(body) })),
  /** "Reenviar cobrança": the notice for where the account stands now (one per hour). */
  resendNonpayment: async (tenantId: string, body: { reason: string }) =>
    unwrap(await request<Envelope<{ tenantId: string; sent: true }>>(`/platform/tenants/${idPath(tenantId)}/nonpayment/resend`, { method: "POST", body: JSON.stringify(body) })),
  /** Admin → E-mails: the last 30 days of e-mails put on the queue (newest first). */
  sales: async (range: { from?: string; to?: string; group?: PlatformSalesGroup } = {}, signal?: AbortSignal) =>
    unwrap(await request<Envelope<PlatformSalesReport>>(`/platform/sales${query(range)}`, { signal })),
  salesPayments: async (range: { from?: string; to?: string } = {}, signal?: AbortSignal) =>
    unwrap(await request<Envelope<PlatformSalesPayment[]>>(`/platform/sales/payments${query(range)}`, { signal })),
  emails: async (filter: { q?: string; status?: PlatformEmailStatus; limit?: number } = {}, signal?: AbortSignal) =>
    unwrap(await request<Envelope<PlatformEmail[]>>(`/platform/emails${query(filter)}`, { signal })),
  /** Sends the receipt of a Pix plan payment again (to the billing e-mail, else the owners). */
  resendReceipt: async (tenantId: string, paymentId: string, body: { reason: string }) =>
    unwrap(await request<Envelope<{ paymentId: string; sentTo: string[] }>>(`/platform/tenants/${idPath(tenantId)}/payments/${idPath(paymentId)}/receipt`, { method: "POST", body: JSON.stringify(body) })),
  /** Returns a whole paid Pix payment to the buyer and takes back its unused notes (or the plan, when asked). */
  refundPayment: async (tenantId: string, paymentId: string, body: { reason: string; endPlan: boolean }) =>
    unwrap(await request<Envelope<PaymentRefundResult>>(`/platform/tenants/${idPath(tenantId)}/payments/${idPath(paymentId)}/refund`, { method: "POST", body: JSON.stringify(body) })),
  /** Admin → Sistema: API and worker heartbeats, migrations, queue, calculator and portals. */
  system: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformSystemStatus>>("/platform/system", { signal })),
  billingHealth: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformBillingHealth>>("/platform/billing-health", { signal })),
  /** Cloud or self-hosted; the API and the worker restart by themselves to apply it. */
  setDeploymentMode: async (mode: DeploymentMode) =>
    unwrap(await request<Envelope<PlatformPaymentSettings>>("/platform/payment-settings/deployment-mode", { method: "PUT", body: JSON.stringify({ mode }) })),
  paymentSettings: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformPaymentSettings>>("/platform/payment-settings", { signal })),
  savePaymentSettings: async (body: PaymentSettingsBody) =>
    unwrap(await request<Envelope<PlatformPaymentSettings>>("/platform/payment-settings", { method: "PUT", body: JSON.stringify(body) })),
  checkStripe: async () => unwrap(await request<Envelope<StripeCheckResult>>("/platform/payment-settings/stripe/check", { method: "POST" })),
  /** Creates the plan prices, the customer portal and the webhook in the Stripe account. */
  provisionStripe: async () => unwrap(await request<Envelope<StripeCheckResult>>("/platform/payment-settings/stripe/provision", { method: "POST" })),
  checkWoovi: async () => unwrap(await request<Envelope<WooviCheckResult>>("/platform/payment-settings/woovi/check", { method: "POST" })),
  /** Registers the Pix webhooks in the Woovi account with a new token (saved encrypted). */
  provisionWoovi: async () => unwrap(await request<Envelope<WooviCheckResult>>("/platform/payment-settings/woovi/provision", { method: "POST" })),
  checkEfi: async () => unwrap(await request<Envelope<EfiCheckResult>>("/platform/payment-settings/efi/check", { method: "POST" })),
  /** Points the Efí Pix key's notifications to the API, with a new token (saved encrypted). */
  provisionEfi: async () => unwrap(await request<Envelope<EfiCheckResult>>("/platform/payment-settings/efi/provision", { method: "POST" })),
  pixKeyPayments: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformPixKeyPayment[]>>("/platform/payment-settings/pix-key/payments", { signal })),
  /** Delivers the plan or the notes. `statementRef`: the statement entry that shows the money. */
  confirmPixKey: async (id: string, statementRef?: string) =>
    unwrap(await request<Envelope<{ id: string; status: "paid" }>>(`/platform/payment-settings/pix-key/payments/${idPath(id)}/confirm`, { method: "POST", body: JSON.stringify(statementRef ? { statementRef } : {}) })),
  rejectPixKey: async (id: string) =>
    unwrap(await request<Envelope<{ id: string; status: "cancelled" }>>(`/platform/payment-settings/pix-key/payments/${idPath(id)}/reject`, { method: "POST" })),
  /** Reads an OFX or CSV statement and proposes matches; confirms nothing. */
  reviewStatement: async (content: string) =>
    unwrap(await request<Envelope<StatementReview>>("/platform/payment-settings/pix-key/statement", { method: "POST", body: JSON.stringify({ content }) })),
  /** The UFs whose NF-e is in the SVC (contingency) right now. */
  svcStates: async (signal?: AbortSignal) => unwrap(await request<Envelope<PlatformSvcState[]>>("/platform/contingency", { signal })),
  /** Takes one UF out of the SVC by hand. The reason is kept in the audit trail. */
  exitSvc: async (uf: string, tpAmb: 1 | 2, body: { reason: string }) =>
    unwrap(await request<Envelope<{ uf: string; tpAmb: 1 | 2; mode: "none" }>>(`/platform/contingency/${idPath(uf)}/${tpAmb}/exit`, { method: "POST", body: JSON.stringify(body) })),
};

/** Currency from integer cents, in the user's locale. */
export function formatBrl(cents: number, locale: string): string {
  return new Intl.NumberFormat(locale === "pt" ? "pt-BR" : locale, { style: "currency", currency: "BRL" }).format(cents / 100);
}

export type AccountDeletionResult = {
  deletedAt: string;
  sessionsRevoked: number;
  apiKeysDeleted: number;
  mcpConnectionsRevoked: number;
  certificatesErased: number;
  customersDeleted: number;
  memberships: number;
};
