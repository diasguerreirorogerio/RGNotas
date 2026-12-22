import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/browser";
import type { InvoiceOriginKind } from "@/lib/invoice-origin";
import type { PriceRule } from "./price-rules";
import type { ProductFavorite, ProductFavoriteInput, StockAdjustment, StockMovement, ProductImportResult, CustomerImportResult, CustomerPatch, ServiceFavorite, ServiceFavoriteInput, ForeignCustomer, SavedCustomer, CustomerRegistryInfo, ImportJob, ImportRow, FiscalEventFilter, FiscalEventPage, FiscalEventSummary, ReceivedNfseFilter, ReceivedNfsePage, FreightFilter, FreightNotePage, FreightSyncState, FiscalEventsHealth, RecoverNsuOutcome, PurchaseNote, PurchaseNoteEvent, PurchaseReturnDraft, PurchaseNoteManifestation, PurchaseNotePage, PurchaseNoteSyncOutcome, PurchaseNoteSyncState, ImportStart, ImportStatus, InvoiceSchedule, ScheduleFrequency, SchedulePixCharge, ScheduleRun, PaymentRecord, PixSubscription, ApiKey, ApiKeyCreated, CreditBalance, CreditTransaction, PlanSlug, Company, Certificate, Invoice, InvoiceStatus, CancellationReasonCode, InvoiceEvent, BillingPlan, BillingUsage, CreateCompanyInput, CompanyFormInput, InvoiceCalculation, CompanyFiscalProfile, FiscalProfileInput, CompanyServiceTaxProfile, ServiceTaxProfileInput, UpdateCompanyInput, CreateInvoiceInput, PlanQuote, WebhookEndpoint, WebhookDelivery, WebhookDeliveriesQuery, WebhookEvent, DeliveryStats, Inventory } from "./types";
import type { AuditActorFilter, AuditEvent } from "./audit";
import type { NfeCreateInput } from "./nfe";
import type { MeiLimit } from "./mei-limit";
import type { KitComponent, ProductStructure, ProductVariant } from "./product-structure";
import type { OnlineOrder, OnlineOrderStatus, OnlineStoreConnection } from "./online-store";
import type { MeiReport } from "./mei-report";
import type { StoreCreditAccount, StoreCreditDetail } from "./store-credit";
import type { ProductOrder, ProductOrderInput, ProductOrderStatus } from "./product-orders";
export type { ApiKey, ApiKeyCreated, WebhookEndpoint, WebhookDelivery, WebhookEvent, DeliveryStats } from "./types";

// Dashboard credentials are always the browser's HttpOnly cookie.
const configuredBase = process.env.NEXT_PUBLIC_API_URL ?? "/api/proxy/v1";
const BASE = configuredBase.replace(/\/$/, "").replace(/(?:\/v1)?$/, "/v1");
type Envelope<T> = { data: T };
type ListBody<T> = { data: T[]; pagination?: { limit?: number; hasMore?: boolean; nextCursor?: string | null } };
export interface PageParams { limit?: number; cursor?: string }
export interface Page<T> { items: T[]; hasMore: boolean; nextCursor: string | null }
export interface ApiErrorDetail { field: string; code: string; message: string; /** Lowest value accepted, when the API says it (NFE_NUMBER_BELOW_CURRENT). */ minimum?: number }
export function unwrap<T>(body: { data: T } | null): T {
  if (body && typeof body === "object" && "data" in body && (body as { data?: T }).data !== undefined) return (body as { data: T }).data;
  throw new ApiError(502, "Invalid response payload.");
}
/** Follows nextCursor until exhausted; for small collections (keys, members, endpoints). */
export async function collectAll<T>(fetchPage: (cursor?: string) => Promise<Page<T>>, maxPages = 20): Promise<T[]> {
  const items: T[] = []; let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) { const page = await fetchPage(cursor); items.push(...page.items); if (!page.hasMore || !page.nextCursor) break; cursor = page.nextCursor; }
  return items;
}
export function toPage<T>(body: { data: T[]; pagination?: { limit?: number; hasMore?: boolean; nextCursor?: string | null } } | null): Page<T> {
  const items = Array.isArray(body?.data) ? body.data : [];
  const pagination = body?.pagination;
  return { items, hasMore: pagination?.hasMore === true && typeof pagination?.nextCursor === "string", nextCursor: typeof pagination?.nextCursor === "string" ? pagination.nextCursor : null };
}
export interface AvailableTenant { tenantId: string; membershipId: string; role: string; establishmentName: string }
export interface AuthContext { authUserId: string; activeTenantId: string; role: string; permissions: string[]; availableTenants: AvailableTenant[] }
export interface Profile { name: string; email: string; weeklySummary?: boolean }
/** What the workspace may use besides the basics; today only NF-e (released per account by the platform). */
/** What the app needs about the product: whether NF-e and NFC-e can be issued in production (the one release switch). */
export interface SessionFeatures { nfeProduction: boolean }
export interface SessionPayload { status: "authenticated"; context: AuthContext; profile?: Profile; activeTenantId: string; availableTenants: AvailableTenant[]; permissions: string[]; isPlatformAdmin?: boolean; features?: SessionFeatures; expiresAt: string; csrfToken: string; impersonation?: Impersonation | null }
/** "Ver como o cliente" (Admin → Usuários): the platform admin's read-only view of this account. */
export interface Impersonation { adminEmail: string; reason: string; expiresAt: string }
export interface MagicLinkChallenge { challengeId: string; expiresAt: string; resendAvailableAt: string }
export type OAuthProvider = "google" | "github";
export type OAuthProviders = Record<OAuthProvider, boolean>;

export interface MagicLinkVerified { expiresAt: string; isNewUser: boolean; csrfToken: string }
/** The e-mail code was right, but the account also asks for the authenticator app code. */
export interface TwoFactorPending { twoFactorRequired: true; setupRequired: boolean; expiresAt: string; isNewUser: boolean }
export interface TwoFactorChallengeInfo { expiresAt: string; setupRequired: boolean }
export interface TwoFactorSetup { secret: string; otpauthUrl: string }
export interface TwoFactorVerified extends MagicLinkVerified { recoveryCodes: string[] | null; next: string | null }
export interface TwoFactorStatus { enabled: boolean; required: boolean; enabledAt: string | null; recoveryCodesLeft: number }
export function isTwoFactorPending(value: MagicLinkVerified | TwoFactorPending): value is TwoFactorPending { return (value as TwoFactorPending).twoFactorRequired === true; }

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public retryAfterSeconds?: number, public details?: ApiErrorDetail[], public requestId?: string) { super(message); this.name = "ApiError"; }
}
/** The API refused a new company because the account is at its limit (no plan allows one). */
export function isCompanyLimitError(cause: unknown): boolean {
  return cause instanceof ApiError && cause.status === 422 && /company[ _]limit[ _]exceeded/i.test(cause.message);
}
export type FiscalEnvironment = "test" | "live";
const FISCAL_ENV_KEY = "rgnotas_fiscal_environment";
export function getFiscalEnvironment(): FiscalEnvironment {
  if (typeof window === "undefined") return "test";
  return (localStorage.getItem(FISCAL_ENV_KEY) as FiscalEnvironment) ?? "test";
}
export function setFiscalEnvironment(env: FiscalEnvironment): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(FISCAL_ENV_KEY, env);
  // Notify other tabs
  try { window.dispatchEvent(new StorageEvent("storage", { key: FISCAL_ENV_KEY, newValue: env })); } catch {}
}
let csrfToken: string | null = null;
let csrfGeneration = 0;
let csrfRefresh: Promise<void> | null = null;
const unauthorizedListeners = new Set<() => void>();
export function onUnauthorized(listener: () => void) { unauthorizedListeners.add(listener); return () => { unauthorizedListeners.delete(listener); }; }
export type SuspensionKind = "admin" | "nonpayment";
const suspendedListeners = new Set<(kind: SuspensionKind) => void>();
/**
 * The account is suspended: by the platform team (every call but the session answers ACCOUNT_SUSPENDED)
 * or for an unpaid plan (ACCOUNT_SUSPENDED_NONPAYMENT; billing and plans still answer, so it can pay).
 */
export function onAccountSuspended(listener: (kind: SuspensionKind) => void) { suspendedListeners.add(listener); return () => { suspendedListeners.delete(listener); }; }
const maintenanceListeners = new Set<(message: string | null) => void>();
/** The platform is in maintenance mode: signed-in calls answer 503 MAINTENANCE with the team's message. */
export function onMaintenance(listener: (message: string | null) => void) { maintenanceListeners.add(listener); return () => { maintenanceListeners.delete(listener); }; }
export function setCsrfToken(token: string | null) { csrfToken = token || null; csrfGeneration++; csrfRefresh = null; }
export function getCsrfToken() { return csrfToken; }
const publicMutations = new Set(["/auth/magic-link/request", "/auth/magic-link/verify", "/auth/two-factor/challenge/setup", "/auth/two-factor/challenge/verify", "/email-preferences/weekly-summary/unsubscribe", "/email-preferences/weekly-summary/resubscribe"]);
function invalidateSession() { setCsrfToken(null); for (const listener of unauthorizedListeners) listener(); }
async function ensureCsrf() {
  if (csrfToken) return;
  if (!csrfRefresh) {
    const generation = csrfGeneration;
    const refresh = request<Envelope<SessionPayload>>("/auth/session").then(({ data }) => {
      if (generation !== csrfGeneration) throw new ApiError(401, "Session changed. Please try again.");
      if (!data?.csrfToken) throw new ApiError(401, "Session unavailable.");
      csrfToken = data.csrfToken;
    });
    csrfRefresh = refresh;
    void refresh.finally(() => { if (csrfRefresh === refresh) csrfRefresh = null; }).catch(() => {});
  }
  return csrfRefresh;
}
function retryAfter(response: Response): number | undefined {
  const raw = response.headers.get("Retry-After");
  if (!raw) return;
  const seconds = Number(raw);
  return Number.isFinite(seconds) ? Math.max(0, seconds) : Math.max(0, Math.ceil((Date.parse(raw) - Date.now()) / 1000));
}
/** A dashboard call the proxy does not allow is our bug, not the user's: tell PostHog (path shape only, no ids). */
function reportRouteUnavailable(url: string) {
  const path = url ? new URL(url, "http://local").pathname.replace(/\/[^/]*\d[^/]*/g, "/:id") : "unknown";
  void import("./posthog").then(({ loadPostHog }) => loadPostHog()).then((posthog) => posthog?.capture("proxy_route_unavailable", { path })).catch(() => {});
}
async function responseError(response: Response, publicRequest: boolean, generation: number): Promise<never> {
  const body = await response.json().catch(() => null);
  if (generation === csrfGeneration) {
    if (response.status === 401 && !publicRequest) invalidateSession();
    if (response.status === 403 && typeof body?.message === "string" && /CSRF token/i.test(body.message)) setCsrfToken(null);
  }
  if (response.status === 403 && typeof body?.code === "string" && /^(ERROR_)?ACCOUNT_SUSPENDED(_NONPAYMENT)?$/i.test(body.code)) {
    const kind: SuspensionKind = /NONPAYMENT$/i.test(body.code) ? "nonpayment" : "admin";
    for (const listener of suspendedListeners) listener(kind);
  }
  if (response.status === 503 && typeof body?.code === "string" && /^(ERROR_)?MAINTENANCE$/i.test(body.code)) for (const listener of maintenanceListeners) listener(typeof body.message === "string" ? body.message : null);
  const message = typeof body?.message === "string" ? body.message : `Request failed (${response.status})`;
  if (body?.code === "proxy_route_unavailable") reportRouteUnavailable(response.url);
  const details = Array.isArray(body?.details) ? (body.details as ApiErrorDetail[]).filter((d) => d && typeof d.field === "string") : undefined;
  throw new ApiError(response.status, message, typeof body?.code === "string" ? body.code : undefined, retryAfter(response), details, typeof body?.requestId === "string" ? body.requestId : undefined);
}
export async function request<T>(path: string, options: RequestInit = {}, binary = false): Promise<T> {
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/v1/")) throw new Error("Invalid API path");
  const method = (options.method ?? "GET").toUpperCase();
  const mutation = !["GET", "HEAD", "OPTIONS"].includes(method);
  const publicRequest = publicMutations.has(path);
  if (mutation && !publicRequest) await ensureCsrf();
  const headers = new Headers(options.headers);
  headers.delete("Authorization"); headers.delete("x-api-key");
  headers.set("Accept", binary ? "application/pdf, application/xml, text/csv, application/zip" : "application/json");
  if (options.body instanceof FormData) headers.delete("Content-Type");
  else if (options.body) headers.set("Content-Type", "application/json");
  if (mutation && !publicRequest && csrfToken) headers.set("x-csrf-token", csrfToken);
  else headers.delete("x-csrf-token");
  if (!headers.has("X-RGNotas-Environment")) headers.set("X-RGNotas-Environment", getFiscalEnvironment());
  let response: Response;
  const generation = csrfGeneration;
  try { response = await fetch(`${BASE}${path}`, { ...options, method, headers, credentials: "include", cache: "no-store" }); }
  catch (error) { if (error instanceof Error && error.name === "AbortError") throw error; throw new ApiError(0, "Could not connect to the server."); }
  if (!response.ok) return responseError(response, publicRequest, generation);
  if (response.status === 204) return null as T;
  return (binary ? response.blob() : response.json()) as Promise<T>;
}
const json = (body: unknown, method = "POST"): RequestInit => ({ method, body: JSON.stringify(body) });
export const idPath = (id: string) => encodeURIComponent(id);
export function query(params: object): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") qs.set(key, String(value));
  return qs.size ? `?${qs}` : "";
}
export const auth = {
  session: async (signal?: AbortSignal) => {
    const { data } = await request<Envelope<SessionPayload>>("/auth/session", { signal });
    if (data?.status !== "authenticated" || !data.context?.authUserId || !data.csrfToken || !Array.isArray(data.permissions)) throw new ApiError(502, "Invalid session response.");
    return data;
  },
  logout: () => request<null>("/auth/session/logout", { method: "POST" }),
  /** The signed-in person's own name. */
  updateProfile: async (name: string) => unwrap(await request<Envelope<{ name: string }>>("/auth/profile", json({ name }, "PATCH"))),
  /** The signed-in person's choice about the weekly summary e-mail. */
  setWeeklySummary: async (weeklySummary: boolean) => unwrap(await request<Envelope<{ weeklySummary: boolean }>>("/email-preferences", json({ weeklySummary }, "PATCH"))),
  /** The "stop receiving" link of the weekly summary: no login, the signed token says who. */
  unsubscribeWeekly: (token: string) => request<Envelope<{ weeklySummary: false }>>("/email-preferences/weekly-summary/unsubscribe", json({ token })),
  /** Undo of the link above (same token): turns the weekly summary back on. */
  resubscribeWeekly: (token: string) => request<Envelope<{ weeklySummary: true }>>("/email-preferences/weekly-summary/resubscribe", json({ token })),
  /** Which social sign-in providers the server has configured. */
  oauthProviders: async () => (await request<Envelope<OAuthProviders>>("/auth/oauth/providers")).data,
  /** Where the browser goes to start a social sign-in (the API redirects to the provider). */
  oauthStartUrl: (provider: OAuthProvider, next?: string) => `${BASE}/auth/oauth/${provider}/authorize${next ? `?next=${encodeURIComponent(next)}` : ""}`,
  switchTenant: async (tenantId: string) => (await request<Envelope<Omit<SessionPayload, "status">>>("/auth/session/tenant", json({ tenantId }))).data,
  me: async () => (await request<Envelope<AuthContext>>("/auth/me")).data,
  magicLinkRequest: async (email: string) => (await request<Envelope<MagicLinkChallenge>>("/auth/magic-link/request", json({ email }))).data,
  magicLinkVerify: async (email: string, challengeId: string, code: string) => (await request<Envelope<MagicLinkVerified | TwoFactorPending>>("/auth/magic-link/verify", json({ email, challengeId, code }))).data,
  /** The sign-in waiting for the authenticator code (read from its short-lived cookie). */
  twoFactorChallenge: async () => (await request<Envelope<TwoFactorChallengeInfo>>("/auth/two-factor/challenge")).data,
  /** First-time setup during sign-in (an admin who has no authenticator yet). */
  twoFactorChallengeSetup: async () => (await request<Envelope<TwoFactorSetup>>("/auth/two-factor/challenge/setup", { method: "POST" })).data,
  twoFactorChallengeVerify: async (code: string) => (await request<Envelope<TwoFactorVerified>>("/auth/two-factor/challenge/verify", json({ code }))).data,
  /** "Entrar com passkey": the options for the browser, then its signed answer. */
  passkeyLoginOptions: async () => (await request<Envelope<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }>>("/auth/passkeys/login/options", { method: "POST" })).data,
  passkeyLogin: async (challengeId: string, response: AuthenticationResponseJSON, next?: string) => (await request<Envelope<PasskeyLoginResult | TwoFactorPending>>("/auth/passkeys/login", json({ challengeId, response, ...(next ? { next } : {}) }))).data,
};
export interface PasskeyLoginResult extends MagicLinkVerified { next: string | null }
/** A passkey of the signed-in person (Settings → Passkeys). */
export interface Passkey { id: string; name: string; synced: boolean; createdAt: string; lastUsedAt: string | null }
export const passkeys = {
  list: async () => unwrap(await request<Envelope<Passkey[]>>("/auth/passkeys")),
  registerOptions: async () => unwrap(await request<Envelope<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }>>("/auth/passkeys/register/options", { method: "POST" })),
  register: async (challengeId: string, response: RegistrationResponseJSON, name?: string) => unwrap(await request<Envelope<Passkey>>("/auth/passkeys/register", json({ challengeId, response, ...(name ? { name } : {}) }))),
  rename: async (id: string, name: string) => unwrap(await request<Envelope<Passkey>>(`/auth/passkeys/${idPath(id)}`, json({ name }, "PATCH"))),
  remove: async (id: string) => { await request<Envelope<null>>(`/auth/passkeys/${idPath(id)}`, { method: "DELETE" }); },
};
/** A browser where the person is signed in (Settings → Sessões e dispositivos). */
export interface SessionDevice { id: string; browser: string | null; os: string | null; mobile: boolean; loginMethod: string | null; ipPrefix: string | null; createdAt: string; lastSeenAt: string; expiresAt: string; current: boolean }
export const sessionDevices = {
  list: async () => unwrap(await request<Envelope<SessionDevice[]>>("/auth/sessions")),
  revoke: async (id: string) => unwrap(await request<Envelope<{ revoked: true }>>(`/auth/sessions/${idPath(id)}`, { method: "DELETE" })),
  revokeOthers: async () => unwrap(await request<Envelope<{ revoked: number }>>("/auth/sessions/revoke-others", { method: "POST" })),
};
/** Two-step verification of the signed-in person (Settings). */
export const twoFactor = {
  status: async () => unwrap(await request<Envelope<TwoFactorStatus>>("/auth/two-factor")),
  setup: async () => unwrap(await request<Envelope<TwoFactorSetup>>("/auth/two-factor/setup", { method: "POST" })),
  enable: async (code: string) => unwrap(await request<Envelope<{ recoveryCodes: string[] }>>("/auth/two-factor/enable", json({ code }))),
  disable: async (code: string) => unwrap(await request<Envelope<{ enabled: false }>>("/auth/two-factor/disable", json({ code }))),
  regenerateRecoveryCodes: async (code: string) => unwrap(await request<Envelope<{ recoveryCodes: string[] }>>("/auth/two-factor/recovery-codes", json({ code }))),
};
export const apiKeys = {
  list: async (params: PageParams = {}) => toPage(await request<ListBody<ApiKey>>(`/auth/api-keys${query(params)}`)),
  create: async (data: { name: string; environment: string; scope: string; expiresAt?: string }) => unwrap(await request<Envelope<ApiKeyCreated>>("/auth/api-keys", json(data))),
  delete: async (id: string) => unwrap(await request<Envelope<{ deleted: boolean }>>(`/auth/api-keys/${idPath(id)}`, { method: "DELETE" })),
};
/** Account audit trail (admins only). The wire already uses camelCase; only the filter name is snake_case. */
export const auditEvents = {
  list: async (params: { actorType?: Exclude<AuditActorFilter, "all">; from?: string; to?: string; cursor?: string; limit?: number } = {}, signal?: AbortSignal): Promise<Page<AuditEvent>> => {
    const { actorType, ...rest } = params;
    return toPage(await request<ListBody<AuditEvent>>(`/audit-events${query({ ...rest, actor_type: actorType })}`, { signal }));
  },
};
// Avulso credit purchases are gone (preview/confirm return 410): balance and history only.
export const credits = {
  balance: async () => unwrap(await request<Envelope<CreditBalance>>("/credits")),
  history: async (params: PageParams = {}, signal?: AbortSignal) => toPage(await request<ListBody<CreditTransaction>>(`/credits/history${query(params)}`, { signal })),
};
export const plans = {
  list: async (cycle: "monthly" | "annual" = "monthly", params: PageParams = {}) => toPage(await request<ListBody<PlanQuote>>(`/plans${query({ cycle, ...params })}`)),
  /** One plan, also an unlisted (sold by link) or retired one. */
  get: async (slug: string, cycle: "monthly" | "annual" = "monthly") => unwrap(await request<Envelope<PlanQuote>>(`/plans/${encodeURIComponent(slug)}${query({ cycle })}`)),
};
/** Public registry data of a CNPJ (same shape the API returns), used to pre-fill forms. */
export interface CnpjProfile {
  legalName: string; tradeName: string;
  address: { zip: string; street: string; number: string; complement: string; district: string; city: string; state: string };
  municipalityCode: string | null; simples: boolean | null; mei: boolean | null; active: boolean; situation: string;
  /** Main activity and the others (CNAE, 7 digits). */
  cnae?: { code: string; description: string } | null; secondaryCnaes?: { code: string; description: string }[];
  /** Service code that fits the main activity: only a suggestion, the person decides. Absent or null when unsure. */
  suggestedServiceCode?: { code: string; description: string } | null;
}
export const cnpj = { lookup: async (taxId: string, signal?: AbortSignal) => unwrap(await request<Envelope<CnpjProfile>>(`/cnpj/${idPath(taxId)}`, { signal })) };
export interface CompanyWire extends Omit<Company, "address"> {
  addressStreet?: string; addressNumber?: string; addressComplement?: string; addressDistrict?: string; addressCity?: string; addressState?: string; addressZip?: string;
}
export function adaptCompany(wire: CompanyWire): Company {
  return { ...wire, address: { street: wire.addressStreet, number: wire.addressNumber, complement: wire.addressComplement, district: wire.addressDistrict, city: wire.addressCity, state: wire.addressState, zip: wire.addressZip } };
}
export interface DpsSequence { series: string; lastNumber: number }
export interface DpsNumberingCheck { series: string; nextNumber: number; usedNumbers: number[]; suggestedNext: number; moreMayBeUsed: boolean; checkedAt: string | null }
export const companies = {
  fiscalProfiles: async (id: string, signal?: AbortSignal) => unwrap(await request<Envelope<CompanyFiscalProfile[]>>(`/companies/${idPath(id)}/fiscal-profile`, { signal })),
  saveFiscalProfile: async (id: string, input: FiscalProfileInput) => unwrap(await request<Envelope<CompanyFiscalProfile>>(`/companies/${idPath(id)}/fiscal-profile`, json(input, "PUT"))),
  approveFiscalProfile: async (id: string, profileId: string) => unwrap(await request<Envelope<CompanyFiscalProfile>>(`/companies/${idPath(id)}/fiscal-profile/${idPath(profileId)}/approve`, json({}))),
  serviceTaxProfiles: async (id: string, date: string, signal?: AbortSignal) => unwrap(await request<Envelope<CompanyServiceTaxProfile[]>>(`/companies/${idPath(id)}/service-tax-profiles${query({ date })}`, { signal })),
  createServiceTaxProfile: async (id: string, input: ServiceTaxProfileInput) => unwrap(await request<Envelope<CompanyServiceTaxProfile>>(`/companies/${idPath(id)}/service-tax-profiles`, json(input))),
  updateServiceTaxProfile: async (id: string, serviceId: string, input: Partial<ServiceTaxProfileInput>) => unwrap(await request<Envelope<CompanyServiceTaxProfile>>(`/companies/${idPath(id)}/service-tax-profiles/${idPath(serviceId)}`, json(input, "PATCH"))),
  approveServiceTaxProfile: async (id: string, serviceId: string) => unwrap(await request<Envelope<CompanyServiceTaxProfile>>(`/companies/${idPath(id)}/service-tax-profiles/${idPath(serviceId)}/approve`, json({}))),

  /** The MEI annual limit; `applicable: false` for a company that is not MEI. */
  customerPortalLink: async (id: string, taxId: string, renew = false) => unwrap(await request<Envelope<{ url: string }>>(`/companies/${idPath(id)}/customer-portal-link`, json({ taxId, renew }, "POST"))),
  meiLimit: async (id: string, year?: number, signal?: AbortSignal) => unwrap(await request<Envelope<MeiLimit>>(`/companies/${idPath(id)}/mei-limit${query(year ? { year } : {})}`, { signal })),
  setMeiManualRevenue: async (id: string, year: number, amount: number) => unwrap(await request<Envelope<MeiLimit>>(`/companies/${idPath(id)}/mei-limit/manual-revenue`, json({ year, amount }, "PUT"))),
  meiReport: async (id: string, year: number, signal?: AbortSignal) => unwrap(await request<Envelope<MeiReport>>(`/companies/${idPath(id)}/mei-report${query({ year })}`, { signal })),
  setMeiWithoutNote: async (id: string, year: number, month: number, reais: { commerce: number; industry: number; services: number }) => unwrap(await request<Envelope<MeiReport>>(`/companies/${idPath(id)}/mei-report/${year}/${month}/without-note`, json(reais, "PUT"))),
  dpsSequence: async (id: string, signal?: AbortSignal) => unwrap(await request<Envelope<DpsSequence>>(`/companies/${idPath(id)}/dps-sequence`, { signal })),
  checkDpsNumbering: async (id: string) => unwrap(await request<Envelope<DpsNumberingCheck>>(`/companies/${idPath(id)}/dps-sequence/check`, json({}))),
  confirmDpsNumbering: async (id: string, lastNumber?: number) => unwrap(await request<Envelope<DpsSequence>>(`/companies/${idPath(id)}/dps-sequence/confirm`, json(lastNumber === undefined ? {} : { lastNumber }))),
  setDpsSequence: async (id: string, lastNumber: number) => unwrap(await request<Envelope<DpsSequence>>(`/companies/${idPath(id)}/dps-sequence`, json({ lastNumber }, "PUT"))),
  list: async (params: PageParams = {}, signal?: AbortSignal): Promise<Page<Company>> => { const page = toPage(await request<ListBody<CompanyWire>>(`/companies${query(params)}`, { signal })); return { ...page, items: page.items.map(adaptCompany) }; },
  get: async (id: string, signal?: AbortSignal) => adaptCompany(unwrap(await request<Envelope<CompanyWire>>(`/companies/${idPath(id)}`, { signal }))),
  create: async (data: CompanyFormInput & Pick<CreateCompanyInput, "taxId" | "taxRegime">) => adaptCompany(unwrap(await request<Envelope<CompanyWire>>("/companies", json(data)))),
  update: async (id: string, data: UpdateCompanyInput) => adaptCompany(unwrap(await request<Envelope<CompanyWire>>(`/companies/${idPath(id)}`, json(data, "PATCH")))),
  delete: async (id: string) => (await request<Envelope<null>>(`/companies/${idPath(id)}`, { method: "DELETE" })).data,
};
export const certificates = {
  list: async (companyId: string, params: PageParams = {}, signal?: AbortSignal) => toPage(await request<ListBody<Certificate>>(`/companies/${idPath(companyId)}/certificates${query(params)}`, { signal })),
  create: async (companyId: string, formData: FormData) => unwrap(await request<Envelope<Certificate>>(`/companies/${idPath(companyId)}/certificates`, { method: "POST", body: formData })),
  delete: (companyId: string, certId: string) => request<null>(`/companies/${idPath(companyId)}/certificates/${idPath(certId)}`, { method: "DELETE" }),
  /** Companies whose newest certificate ends within 30 days or already ended, soonest first. */
  expiring: async (signal?: AbortSignal) => unwrap(await request<Envelope<CertificateRenewal[]>>("/certificates/expiring", { signal })),
  /** Reads the CNPJ, legal name and validity of a certificate before the company exists. Nothing is saved. */
  inspect: async (formData: FormData) => unwrap(await request<Envelope<CertificateIdentity>>("/certificates/inspect", { method: "POST", body: formData })),
};
export interface CertificateIdentity { taxId: string; legalName: string | null; validFrom: string; validUntil: string; expired: boolean }
export interface CertificateRenewal { companyId: string; companyName: string; validUntil: string; daysLeft: number; expired: boolean }
export type InvoiceWire = Omit<Invoice, "customerName" | "customerTaxId" | "serviceDescription">;
export function adaptInvoice(props: InvoiceWire): Invoice {
  // Anonymous consumer invoices have no customer snapshot (the tomador is omitted from the DPS).
  return { ...props, customerName: props.customerSnapshot?.name ?? "", customerTaxId: props.customerSnapshot?.taxId ?? props.customerSnapshot?.foreign?.taxId ?? "", serviceDescription: props.serviceSnapshot.description };
}
/** An NF-e or NFC-e in the overview: a short line, shown in the same table as the NFS-e. */
interface OverviewNfeWire { id: string; type: "nfe" | "nfce"; companyId: string; status: string; number: number | null; accessKey: string | null; amount: string | null; recipientName: string | null; externalId: string | null; authorizedAt: string | null; createdAt: string }
// Statuses of the NF-e that the invoice table does not know fall in the closest one it knows.
const NFE_TO_INVOICE_STATUS: Record<string, InvoiceStatus> = { denied: "rejected", contingency_pending: "processing", discarded: "cancelled" };
export function adaptOverviewNfe(wire: OverviewNfeWire): Invoice {
  return {
    type: wire.type, id: wire.id, tenantId: "", companyId: wire.companyId, externalId: wire.externalId, accessKey: wire.accessKey,
    nfseNumber: wire.number, status: NFE_TO_INVOICE_STATUS[wire.status] ?? (wire.status as InvoiceStatus), amount: Number(wire.amount ?? 0),
    customerName: wire.recipientName ?? "", customerTaxId: "", serviceDescription: "", customerSnapshot: null,
    serviceSnapshot: { description: "" } as Invoice["serviceSnapshot"], competenceDate: wire.createdAt, authorizedAt: wire.authorizedAt, createdAt: wire.createdAt, updatedAt: wire.createdAt,
  };
}
export interface InvoiceQuery extends PageParams { companyId?: string; status?: InvoiceStatus; from?: string; to?: string; externalId?: string; customerTaxId?: string; origin?: InvoiceOriginKind }
export type OverviewPeriod = "7d" | "30d";
export interface InvoiceOverview {
  period: OverviewPeriod;
  from: string;
  to: string;
  timezone: string;
  counts: { authorized: number; rejected: number; processing: number };
  dailyActivity: { date: string; count: number }[];
  recentInvoices: Invoice[];
}
type InvoiceBody = InvoiceWire;
type EventWire = { id: string; invoiceId: string; fromStatus: InvoiceStatus | null; toStatus: InvoiceStatus; createdAt: string; reason: string | null; source?: "portal" | null; portalEvent?: string | null };
export type ReviewAction = "retry" | "discard";
export type ReviewOutcome =
  | { id: string; outcome: "accepted" }
  | { id: string; outcome: "skipped"; reason: "not_found" | "not_in_manual_review" | "changed" | "dps_used_by_other_nfse" };
const REVIEW_BATCH = 100;
/** A SEFAZ that authorizes the NF-e (55) or NFC-e (65) of the account companies' states and is not answering. */
export interface SefazOutage { authority: string; model: 55 | 65; ufs: string[]; authorizer: string; available: false; since: string | null }
export interface FiscalPortalStatus { environment: "test" | "live"; available: boolean; since: string | null; retryAt: string | null; connection?: { state: string; since: string | null; ourSide: boolean }; sefaz?: SefazOutage[] }
/** Whether the national NFS-e portal is answering; while it is not, invoices wait in the queue. */
export const fiscalPortal = {
  status: async (signal?: AbortSignal) => unwrap(await request<Envelope<FiscalPortalStatus>>("/fiscal-portal/status", { signal })),
};
export interface InvoicePackageSummary { month: string; count: number; total: string; limit: number; companyName: string; companyTaxId: string }
export interface AccountantSettings { email: string | null; lastSentMonth: string | null; /** Only on save: a test e-mail was queued to the new address. */ testEmailSent?: boolean }
export type AccountantSendStatus = "sent" | "skipped-test" | "skipped-no-email" | "skipped-empty" | "skipped-too-large" | "skipped-already-sent";
export interface AccountantSendRecord { id: string; month: string; recipient: string; invoiceCount: number; totalCents: number; status: "sent" | "skipped-empty" | "skipped-too-large" | "failed"; trigger: "scheduled" | "manual" | "mcp-or-api"; createdAt: string }
/** The month package (ZIP with xml/, pdf/ and resumo.csv) and the monthly send to the accountant. */
export const invoicePackages = {
  summary: async (companyId: string, month: string, signal?: AbortSignal) => unwrap(await request<Envelope<InvoicePackageSummary>>(`/companies/${idPath(companyId)}/invoice-package/summary${query({ month })}`, { signal })),
  download: (companyId: string, month: string) => request<Blob>(`/companies/${idPath(companyId)}/invoice-package${query({ month })}`, {}, true),
  accountant: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<AccountantSettings>>(`/companies/${idPath(companyId)}/accountant-package`, { signal })),
  accountantSends: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<AccountantSendRecord[]>>(`/companies/${idPath(companyId)}/accountant-package/sends`, { signal })),
  setAccountant: async (companyId: string, accountantEmail: string | null) => unwrap(await request<Envelope<AccountantSettings>>(`/companies/${idPath(companyId)}/accountant-package`, json({ accountantEmail }, "PUT"))),
  sendToAccountant: async (companyId: string, month: string) => unwrap(await request<Envelope<{ status: AccountantSendStatus }>>(`/companies/${idPath(companyId)}/accountant-package/send`, json({ month }))).status,
};
export const invoices = {
  overview: async (period: OverviewPeriod = "7d", signal?: AbortSignal): Promise<InvoiceOverview> => {
    const result = unwrap(await request<Envelope<Omit<InvoiceOverview, "recentInvoices"> & { recentInvoices: (InvoiceWire | OverviewNfeWire)[] }>>(`/invoices/overview${query({ period })}`, { signal }));
    return { ...result, recentInvoices: result.recentInvoices.map((item) => (item.type === "nfe" || item.type === "nfce" ? adaptOverviewNfe(item as OverviewNfeWire) : adaptInvoice(item as InvoiceWire))) };
  },
  /** `environment` overrides the active one for this call only (used to look at both environments). */
  list: async (params: InvoiceQuery = {}, signal?: AbortSignal, environment?: FiscalEnvironment): Promise<Page<Invoice>> => { const page = toPage(await request<ListBody<InvoiceBody>>(`/invoices${query(params)}`, { signal, ...(environment ? { headers: { "X-RGNotas-Environment": environment } } : {}) })); return { ...page, items: page.items.map(adaptInvoice) }; },
  get: async (id: string, signal?: AbortSignal) => adaptInvoice(unwrap(await request<Envelope<InvoiceBody>>(`/invoices/${idPath(id)}`, { signal }))),
  create: async (data: CreateInvoiceInput, idempotencyKey: string) => adaptInvoice(unwrap(await request<Envelope<InvoiceBody>>("/invoices", { ...json(data), headers: { "idempotency-key": idempotencyKey } }))),
  calculate: async (data: CreateInvoiceInput, signal?: AbortSignal) => unwrap(await request<Envelope<InvoiceCalculation>>("/invoices/calculate", { ...json(data), signal })),
  /** Issues the substitute of an authorized invoice. Customer, competence and amount are copied by the API. */
  substitute: async (id: string, data: SubstituteInvoiceInput, idempotencyKey: string) => adaptInvoice(unwrap(await request<Envelope<InvoiceBody>>(`/invoices/${idPath(id)}/substitute`, { ...json(data), headers: { "idempotency-key": idempotencyKey } }))),
  cancel: async (id: string, data: { reason: CancellationReasonCode; description?: string }) => adaptInvoice(unwrap(await request<Envelope<InvoiceBody>>(`/invoices/${idPath(id)}/cancel`, json(data)))),
  xml: (id: string) => request<Blob>(`/invoices/${idPath(id)}/xml`, {}, true),
  pdf: (id: string) => request<Blob>(`/invoices/${idPath(id)}/pdf`, {}, true),
  events: async (id: string, params: PageParams = {}, signal?: AbortSignal): Promise<Page<InvoiceEvent>> => { const page = toPage(await request<ListBody<EventWire>>(`/invoices/${idPath(id)}/events${query(params)}`, { signal })); return { ...page, items: page.items.map((event) => ({ id: event.id, invoiceId: event.invoiceId, from: event.fromStatus, to: event.toStatus, at: event.createdAt, reason: event.reason, source: event.source ?? null, portalEvent: event.portalEvent ?? null } satisfies InvoiceEvent)) }; },
  downloadUrl: async (id: string, format: "pdf" | "xml") => (await request<Envelope<{ downloadUrl: string; expiresAt: string; fileName: string; mimeType: string }>>(`/invoices/${idPath(id)}/download-url`, json({ format }))).data,
  /** Resolves invoices in manual review; sent in chunks of up to 100 (the API limit). */
  review: async (action: ReviewAction, invoiceIds: string[]): Promise<ReviewOutcome[]> => {
    const results: ReviewOutcome[] = [];
    for (let start = 0; start < invoiceIds.length; start += REVIEW_BATCH) {
      const chunk = invoiceIds.slice(start, start + REVIEW_BATCH);
      results.push(...unwrap(await request<Envelope<{ results: ReviewOutcome[] }>>("/invoices/review", json({ action, invoiceIds: chunk }))).results);
    }
    return results;
  },
  /** The permanent download link of an authorized note (page, PDF and XML), to send it by WhatsApp or chat. */
  shareLink: async (id: string) => unwrap(await request<Envelope<{ page: string; pdf: string; xml: string }>>(`/invoices/${idPath(id)}/share-link`, json({}))),
  email: async (id: string, idempotencyKey: string, to?: string) => (await request<Envelope<{ emailId: string; status: string }>>(`/invoices/${idPath(id)}/email`, { ...json(to ? { email: to } : {}), headers: { "idempotency-key": idempotencyKey } })).data,
};
/** A Pix charge made for a note, in the company's own Woovi account. */
export interface PixCharge {
  id: string;
  documentType: "nfse" | "nfe" | "nfce";
  documentId: string;
  documentNumber: string | null;
  amountCents: number;
  dueDate: string;
  status: "open" | "paid" | "cancelled";
  paidAt: string | null;
  paidVia: "pix" | "boleto" | "manual" | null;
  customerName: string | null;
  customerEmail: string | null;
  pix: { brCode: string; qrCodeImage: string | null; paymentLink: string | null; expiresAt: string | null } | null;
  /** Boleto com Pix at Efí: the linha digitável and Efí's pages. */
  billet?: { barcode: string; link: string | null; pdfUrl: string | null } | null;
  /** E-mails the customer a day before, on the due day and 3 days after. */
  remind: boolean;
  lastReminderAt: string | null;
  createdAt: string;
}
export interface CreatePixCharge { dueDays?: number; amountCents?: number; sendEmail?: boolean; email?: string; remind?: boolean; boleto?: boolean }
export const pixCharges = {
  get: async (invoiceId: string, refresh = false) => unwrap(await request<Envelope<PixCharge | null>>(`/invoices/${idPath(invoiceId)}/pix-charge${refresh ? "?refresh=true" : ""}`)),
  create: async (invoiceId: string, body: CreatePixCharge) => unwrap(await request<Envelope<{ charge: PixCharge; created: boolean; emailQueued: boolean }>>(`/invoices/${idPath(invoiceId)}/pix-charge`, json(body))),
  cancel: async (invoiceId: string) => { await request<Envelope<null>>(`/invoices/${idPath(invoiceId)}/pix-charge`, { method: "DELETE" }); },
};
/** Contas a receber: what the notes still have to receive (with or without a Pix). */
export interface Receivable extends PixCharge { companyId: string; overdue: boolean }
export type ReceivableFilter = "open" | "overdue" | "paid" | "cancelled" | "all";
export interface ReceivableTotals { count: number; cents: number }
export interface ReceivableList {
  items: Receivable[];
  total: number;
  summary: { open: ReceivableTotals; overdue: ReceivableTotals; dueSoon: ReceivableTotals; paidThisMonth: ReceivableTotals };
  /** YYYY-MM-DD in São Paulo. */
  today: string;
}
/** Contas a pagar: one installment the company owes a supplier. */
export type PayableStatus = "open" | "paid" | "cancelled";
export interface Payable {
  id: string;
  companyId: string;
  /** The purchase note it came from; null when typed by hand. */
  purchaseNoteId: string | null;
  installment: string | null;
  supplierTaxId: string | null;
  supplierName: string;
  description: string | null;
  /** `YYYY-MM-DD`. */
  dueDate: string;
  /** Decimal text with two places, as `"123.45"`. */
  amount: string;
  status: PayableStatus;
  paidAt: string | null;
  createdAt: string;
}
export interface PayableTotal { count: number; total: string }
export interface PayableList {
  items: Payable[];
  summary: { overdue: PayableTotal; nextSevenDays: PayableTotal; open: PayableTotal };
}
export interface NewPayableInput {
  supplierName: string;
  supplierTaxId?: string;
  description?: string;
  installment?: string;
  dueDate: string;
  amount: number;
}
export const payables = {
  list: async (companyId: string, status?: PayableStatus, signal?: AbortSignal) => unwrap(await request<Envelope<PayableList>>(`/companies/${idPath(companyId)}/payables${query({ status })}`, { signal })),
  create: async (companyId: string, body: NewPayableInput) => unwrap(await request<Envelope<Payable>>(`/companies/${idPath(companyId)}/payables`, json(body))),
  /** Reads the installments of the purchase notes that have the full XML; nothing goes to the SEFAZ. */
  importFromPurchaseNotes: async (companyId: string) => unwrap(await request<Envelope<{ notesRead: number; created: number }>>(`/companies/${idPath(companyId)}/payables/import`, { method: "POST" })),
  markPaid: async (companyId: string, id: string) => unwrap(await request<Envelope<Payable>>(`/companies/${idPath(companyId)}/payables/${idPath(id)}/paid`, { method: "POST" })),
  reopen: async (companyId: string, id: string) => unwrap(await request<Envelope<Payable>>(`/companies/${idPath(companyId)}/payables/${idPath(id)}/reopen`, { method: "POST" })),
  cancel: async (companyId: string, id: string) => unwrap(await request<Envelope<Payable>>(`/companies/${idPath(companyId)}/payables/${idPath(id)}/cancel`, { method: "POST" })),
};

/** Vendedor e comissão: someone who sells at the counter. */
export interface Salesperson { id: string; companyId: string; name: string; /** Percent, decimal text (`"2.50"`). */ commissionPercent: string; active: boolean; /** The member who signs in as this salesperson in the sales app. */ memberEmail?: string | null; maxDiscountPercent?: string | null; monthlyGoalCents?: number | null; createdAt: string }
export interface SalespersonInput { name: string; commissionPercent: number; active?: boolean; memberEmail?: string | null; maxDiscountPercent?: number | null; monthlyGoalCents?: number | null }
export interface CommissionLine { salespersonId: string; name: string; commissionPercent: string; active: boolean; notes: number; /** Decimal text, two places. */ total: string; commission: string }
export interface SalesTeamLine extends CommissionLine { orders: number; soldCents: number; visits: number; customers: number; memberEmail: string | null; maxDiscountPercent: string | null; monthlyGoalCents: number | null }
export type VisitOutcome = "stocked" | "price" | "competitor" | "no_money" | "absent" | "closed" | "other";
export interface SalesVisit { id: string; salespersonId: string; customerTaxId: string | null; customerName: string; outcome: VisitOutcome; note: string | null; visitedAt: string }
export interface SalesCustomer { taxId: string; name: string; phone: string | null; address: { city: string; state: string } | null; salespersonId: string | null; /** One bit per day: 1 Sunday ... 64 Saturday. */ weekdays: number; position: number; lastPurchaseAt: string | null; overdueCents: number; overdueSince: string | null }
export interface SalesProduct { id: string; code: string | null; description: string; ncm: string | null; unitPrice: number | null; /** Changes with the photo; null = no photo. */ photo: string | null }
/** Equipe de vendas: the team behind the sales app (RG Vendas). */
export const salesTeam = {
  results: async (companyId: string, month: string, signal?: AbortSignal) => unwrap(await request<Envelope<{ month: string; lines: SalesTeamLine[]; visits: SalesVisit[] }>>(`/companies/${idPath(companyId)}/sales-team${query({ month })}`, { signal })),
  customers: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<SalesCustomer[]>>(`/companies/${idPath(companyId)}/sales-team/customers`, { signal })),
  assign: (companyId: string, taxId: string, body: { salespersonId: string | null; weekdays: number; position: number }) => request<null>(`/companies/${idPath(companyId)}/sales-team/customers/${idPath(taxId)}`, json(body, "PUT")),
  products: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<SalesProduct[]>>(`/companies/${idPath(companyId)}/sales-team/products`, { signal })),
  photo: async (companyId: string, productId: string) => unwrap(await request<Envelope<{ mime: string; version: string; content: string }>>(`/field-sales/companies/${idPath(companyId)}/products/${idPath(productId)}/photo`)),
  savePhoto: async (companyId: string, productId: string, content: string) => unwrap(await request<Envelope<{ version: string }>>(`/companies/${idPath(companyId)}/sales-team/products/${idPath(productId)}/photo`, json({ content }, "PUT"))),
  removePhoto: (companyId: string, productId: string) => request<null>(`/companies/${idPath(companyId)}/sales-team/products/${idPath(productId)}/photo`, { method: "DELETE" }),
};
export const salespeople = {
  list: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<Salesperson[]>>(`/companies/${idPath(companyId)}/salespeople`, { signal })),
  create: async (companyId: string, body: SalespersonInput) => unwrap(await request<Envelope<Salesperson>>(`/companies/${idPath(companyId)}/salespeople`, json(body))),
  update: async (companyId: string, id: string, body: SalespersonInput) => unwrap(await request<Envelope<Salesperson>>(`/companies/${idPath(companyId)}/salespeople/${idPath(id)}`, json(body, "PUT"))),
  /** Links a sale to the salesperson; the sale never depends on it. */
  linkSale: (companyId: string, id: string, nfeDocumentId: string) => request<null>(`/companies/${idPath(companyId)}/salespeople/${idPath(id)}/sales`, json({ nfeDocumentId })),
  /** One line per salesperson for the month (`YYYY-MM`). */
  commissions: async (companyId: string, month: string, signal?: AbortSignal) => unwrap(await request<Envelope<{ month: string; lines: CommissionLine[] }>>(`/companies/${idPath(companyId)}/salespeople/commissions${query({ month })}`, { signal })),
};

/** Preço de atacado e promoção of the products. Every field null removes the rule. */
export interface PriceRuleInput { wholesalePrice: number | null; wholesaleMinQuantity: number | null; promoPrice: number | null; promoStartsOn: string | null; promoEndsOn: string | null }
export const priceRules = {
  list: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<PriceRule[]>>(`/companies/${idPath(companyId)}/price-rules`, { signal })),
  /** Null back when the rule was removed. */
  save: async (companyId: string, productId: string, body: PriceRuleInput) => unwrap(await request<Envelope<PriceRule | null>>(`/companies/${idPath(companyId)}/price-rules/${idPath(productId)}`, json(body, "PUT"))),
};

export const receivables = {
  list: async (params: { filter?: ReceivableFilter; search?: string; limit?: number; offset?: number } = {}) => unwrap(await request<Envelope<ReceivableList>>(`/receivables${query(params)}`)),
  /** "Registrar a receber": no Pix, the customer pays some other way. */
  create: async (invoiceId: string, body: { dueDays?: number; amountCents?: number; remind?: boolean }) => unwrap(await request<Envelope<{ charge: PixCharge; created: boolean; emailQueued: boolean }>>(`/invoices/${idPath(invoiceId)}/receivable`, json(body))),
  markPaid: async (id: string, paidAt?: string) => unwrap(await request<Envelope<Receivable>>(`/receivables/${idPath(id)}/paid`, json(paidAt ? { paidAt } : {}))),
  setRemind: async (id: string, remind: boolean) => unwrap(await request<Envelope<Receivable>>(`/receivables/${idPath(id)}`, json({ remind }, "PATCH"))),
  cancel: async (id: string) => { await request<Envelope<null>>(`/receivables/${idPath(id)}`, { method: "DELETE" }); },
};
/** Orçamentos: a service quote that becomes an NFS-e. */
export type QuoteStatus = "open" | "accepted" | "declined" | "invoiced";
export interface QuoteCustomer { name: string; taxId: string | null; email: string | null; city: string | null; state: string | null }
export interface QuoteService { description: string; code: string; municipalityCode: string | null }
export interface Quote {
  id: string; companyId: string; number: number; customer: QuoteCustomer; service: QuoteService;
  amount: number; amountCents: number; notes: string | null; validUntil: string | null;
  /** Open, accepted or declined and past its valid-until day (São Paulo). */
  expired: boolean; status: QuoteStatus; invoiceId: string | null; invoicedAt: string | null; createdAt: string; updatedAt: string;
}
export interface QuoteInput {
  companyId: string;
  customer: { name: string; taxId?: string; email?: string; city?: string; state?: string };
  service: { description: string; code: string; municipalityCode?: string };
  amountCents: number; notes?: string; validUntil?: string;
}
export const quotes = {
  list: async (params: { status?: QuoteStatus; companyId?: string; limit?: number; offset?: number } = {}) => unwrap(await request<Envelope<{ items: Quote[]; total: number }>>(`/quotes${query(params)}`)),
  get: async (id: string) => unwrap(await request<Envelope<Quote>>(`/quotes/${idPath(id)}`)),
  create: async (input: QuoteInput) => unwrap(await request<Envelope<Quote>>("/quotes", json(input))),
  update: async (id: string, input: QuoteInput) => unwrap(await request<Envelope<Quote>>(`/quotes/${idPath(id)}`, json(input, "PUT"))),
  setStatus: async (id: string, status: Exclude<QuoteStatus, "invoiced">) => unwrap(await request<Envelope<Quote>>(`/quotes/${idPath(id)}/status`, json({ status }))),
  linkInvoice: async (id: string, invoiceId: string) => unwrap(await request<Envelope<Quote>>(`/quotes/${idPath(id)}/invoice`, json({ invoiceId }))),
  remove: async (id: string) => { await request<Envelope<null>>(`/quotes/${idPath(id)}`, { method: "DELETE" }); },
};
/** Loja virtual: the connected Nuvemshop store and its paid orders. */
export const onlineStore = {
  connections: async (signal?: AbortSignal) => unwrap(await request<Envelope<OnlineStoreConnection[]>>("/online-stores", { signal })),
  connect: async (input: { companyId: string; storeId: string; accessToken: string; appSecret: string }) => unwrap(await request<Envelope<OnlineStoreConnection>>("/online-stores", json(input))),
  disconnect: async (id: string) => { await request<Envelope<null>>(`/online-stores/${idPath(id)}`, { method: "DELETE" }); },
  orders: async (status?: OnlineOrderStatus, signal?: AbortSignal) => unwrap(await request<Envelope<OnlineOrder[]>>(`/online-orders${query({ status })}`, { signal })),
  order: async (id: string, signal?: AbortSignal) => unwrap(await request<Envelope<OnlineOrder>>(`/online-orders/${idPath(id)}`, { signal })),
  setStatus: async (id: string, status: "pending" | "ignored") => unwrap(await request<Envelope<OnlineOrder>>(`/online-orders/${idPath(id)}/status`, json({ status }))),
  linkNote: async (id: string, documentId: string) => unwrap(await request<Envelope<OnlineOrder>>(`/online-orders/${idPath(id)}/note`, json({ documentId }))),
};

/** Fiado no balcão: the credit of each saved customer. */
export const storeCredit = {
  accounts: async (signal?: AbortSignal) => unwrap(await request<Envelope<StoreCreditAccount[]>>("/store-credit/customers", { signal })),
  /** Null when the customer was never saved (the API answers 404). */
  account: async (taxId: string, signal?: AbortSignal): Promise<StoreCreditDetail | null> => {
    try { return unwrap(await request<Envelope<StoreCreditDetail>>(`/store-credit/customers/${idPath(taxId)}`, { signal })); }
    catch (cause) { if (cause instanceof ApiError && cause.status === 404) return null; throw cause; }
  },
  /** `limitCents: null` turns fiado off for the customer; `days: null` means 30. */
  setTerms: async (taxId: string, input: { limitCents: number | null; days: number | null }) => unwrap(await request<Envelope<StoreCreditAccount>>(`/store-credit/customers/${idPath(taxId)}`, json(input, "PUT"))),
};

/** Pedidos de produtos that become an NF-e or a NFC-e. */
export const productOrders = {
  list: async (params: { status?: ProductOrderStatus; companyId?: string; limit?: number; offset?: number } = {}, signal?: AbortSignal) => unwrap(await request<Envelope<{ items: ProductOrder[]; total: number }>>(`/product-orders${query(params)}`, { signal })),
  get: async (id: string, signal?: AbortSignal) => unwrap(await request<Envelope<ProductOrder>>(`/product-orders/${idPath(id)}`, { signal })),
  create: async (input: ProductOrderInput) => unwrap(await request<Envelope<ProductOrder>>("/product-orders", json(input))),
  update: async (id: string, input: ProductOrderInput) => unwrap(await request<Envelope<ProductOrder>>(`/product-orders/${idPath(id)}`, json(input, "PUT"))),
  setStatus: async (id: string, status: Exclude<ProductOrderStatus, "invoiced">) => unwrap(await request<Envelope<ProductOrder>>(`/product-orders/${idPath(id)}/status`, json({ status }))),
  /** The NF-e or NFC-e issued from the order. */
  linkNote: async (id: string, documentId: string) => unwrap(await request<Envelope<ProductOrder>>(`/product-orders/${idPath(id)}/note`, json({ documentId }))),
  remove: async (id: string) => { await request<Envelope<null>>(`/product-orders/${idPath(id)}`, { method: "DELETE" }); },
};
/** Settings → Recebimento por Pix: the company's Woovi account. */
export type PixProvider = "woovi" | "efi";
export interface PixAccount { connected: boolean; environment: FiscalEnvironment; provider?: PixProvider | null; webhookReady: boolean; appIdHint: string | null; pixKey?: string | null; updatedAt: string | null }
/** The Efí application's credentials; the certificate is the .p12 in base64. */
export interface EfiPixAccountInput { clientId: string; clientSecret: string; certificate: string; pixKey: string }
export const pixAccount = {
  get: async () => unwrap(await request<Envelope<PixAccount>>("/pix-account")),
  connect: async (appId: string) => unwrap(await request<Envelope<PixAccount>>("/pix-account", json({ appId }, "PUT"))),
  connectEfi: async (input: EfiPixAccountInput) => unwrap(await request<Envelope<PixAccount>>("/pix-account/efi", json(input, "PUT"))),
  disconnect: async () => { await request<void>("/pix-account", { method: "DELETE" }); },
};
interface BillingWire { payment_methods?: Record<PaymentMethod, boolean> & { pix_monthly?: boolean }; plan: { slug: string; name: string; monthly_price_cents: number }; subscription?: { status: string; paid_until: string | null; cancel_at_period_end: boolean; scheduled_plan: string | null; blocked: boolean; pix_subscription?: PixSubscription | null; stripe_portal_available?: boolean; stripe_subscription?: boolean; complimentary?: boolean; complimentary_until?: string | null }; usage: { avulso_balance?: number; credits_used: number; credits_reserved: number; credits_remaining: number; monthly_allowance: number; daily_usage: number; daily_limit: number | null; active_companies: number; max_active_companies: number; period_start?: string; period_end?: string } }
export function adaptBilling(wire: BillingWire): BillingPlan {
  const u = wire.usage;
  return { paymentMethods: wire.payment_methods ?? { pix: true, card: true, pix_key: false }, slug: wire.plan.slug, name: wire.plan.name, monthlyPriceCents: wire.plan.monthly_price_cents, subscription: { status: wire.subscription?.status ?? "none", paidUntil: wire.subscription?.paid_until ?? null, cancelAtPeriodEnd: wire.subscription?.cancel_at_period_end ?? false, scheduledPlan: wire.subscription?.scheduled_plan ?? null, blocked: wire.subscription?.blocked ?? false, pixSubscription: wire.subscription?.pix_subscription ?? null, stripePortalAvailable: wire.subscription?.stripe_portal_available ?? false, stripeSubscription: wire.subscription?.stripe_subscription ?? false, complimentary: wire.subscription?.complimentary ?? false, complimentaryUntil: wire.subscription?.complimentary_until ?? null }, usage: { creditsUsed: u.credits_used, creditsReserved: u.credits_reserved, creditsRemaining: u.credits_remaining, monthlyAllowance: u.monthly_allowance, dailyUsage: u.daily_usage, dailyLimit: u.daily_limit, activeCompanies: u.active_companies, maxActiveCompanies: u.max_active_companies, periodStart: u.period_start ?? "", periodEnd: u.period_end ?? "", avulsoBalance: u.avulso_balance ?? 0 } };
}
export const billing = {
  plan: async (signal?: AbortSignal) => adaptBilling(unwrap(await request<Envelope<BillingWire>>("/billing/plan", { signal }))),
  usage: async () => unwrap(await request<Envelope<BillingUsage>>("/billing/usage")),
  plans: plans.list,
  checkout: async (planSlug: CheckoutPlan, idempotencyKey: string) => { const d = unwrap(await request<Envelope<{ session_id: string; url: string }>>("/billing/checkout", { ...json({ plan_slug: planSlug }), headers: { "idempotency-key": idempotencyKey } })); return { sessionId: d.session_id, url: d.url }; },
  checkoutStatus: async (sessionId: string) => { const d = unwrap(await request<Envelope<{ session_id: string; status: string; payment_status: string; activated: boolean }>>(`/billing/checkout/${idPath(sessionId)}`)); return { sessionId: d.session_id, status: d.status, paymentStatus: d.payment_status, activated: d.activated }; },
  portal: async () => unwrap(await request<Envelope<{ url: string }>>("/billing/portal", { method: "POST" })),
  purchase: async (req: PurchaseRequest, idempotencyKey: string): Promise<PurchaseResult> => {
    const body = req.kind === "avulso"
      ? { kind: "avulso", units: req.units, method: req.method, customer: req.customer }
      : { kind: "plan", plan_slug: req.planSlug, cycle: req.cycle, method: req.method, customer: req.customer, ...(req.couponCode ? { coupon_code: req.couponCode } : {}) };
    return unwrap(await request<Envelope<PurchaseResult>>("/billing/checkout", { ...json(body), headers: { "idempotency-key": idempotencyKey } }));
  },
  /** Checks a coupon against this plan, cycle and way to pay; nothing is reserved. */
  couponPreview: async (code: string, planSlug: CheckoutPlan, cycle: "monthly" | "annual", method: PaymentMethod) =>
    unwrap(await request<Envelope<CouponPreview>>(`/billing/coupons/${idPath(code)}${query({ plan_slug: planSlug, cycle, method })}`)),
  payments: async (signal?: AbortSignal): Promise<PaymentRecord[]> => {
    const rows = unwrap(await request<Envelope<Array<{ id: string; kind: "plan" | "avulso"; plan_slug: string | null; cycle: "monthly" | "annual" | null; units: number | null; amount_cents: number; provider: PaymentRecord["provider"]; paid_at: string | null }>>>("/billing/payments", { signal }));
    return rows.map((r) => ({ id: r.id, kind: r.kind, planSlug: r.plan_slug, cycle: r.cycle, units: r.units, amountCents: r.amount_cents, provider: r.provider, paidAt: r.paid_at }));
  },
  /** How one Pix payment stands (the screen asks this while the QR is open). */
  paymentStatus: async (paymentId: string, signal?: AbortSignal): Promise<PaymentStatus> => {
    const d = unwrap(await request<Envelope<{ id: string; status: PaymentStatus["status"]; kind: "plan" | "avulso"; units: number | null; plan_slug: string | null; paid_at: string | null }>>(`/billing/payments/${idPath(paymentId)}/status`, { signal }));
    return { id: d.id, status: d.status, kind: d.kind, units: d.units, planSlug: d.plan_slug, paidAt: d.paid_at };
  },
  /** The next renewal of a paid plan (null without one): due date, amount and whether it is paid by hand now. */
  renewal: async (signal?: AbortSignal): Promise<RenewalInfo | null> => {
    const d = unwrap(await request<Envelope<{ plan_slug: string; cycle: "monthly" | "annual"; due_date: string; amount_cents: number; method: RenewalInfo["method"]; grace_days: number; renewable: boolean } | null>>("/billing/renewal", { signal }));
    return d && { planSlug: d.plan_slug, cycle: d.cycle, dueDate: d.due_date, amountCents: d.amount_cents, method: d.method, graceDays: d.grace_days, renewable: d.renewable };
  },
  /** The renewal invoice as a PDF (the same file the e-mail carries). */
  renewalInvoice: () => request<Blob>("/billing/renewal/invoice.pdf", {}, true),
  cancelPix: async () => { unwrap(await request<Envelope<{ cancelled: boolean }>>("/billing/pix/cancel", json({}))); },
  changePlan: async (planSlug: PlanSlug, direction: "upgrade" | "downgrade") => { const d = unwrap(await request<Envelope<{ scheduled_plan: string | null; effective_at: string | null }>>(`/billing/${direction}`, json({ plan_slug: planSlug }))); return { scheduledPlan: d.scheduled_plan, effectiveAt: d.effective_at }; },
};
/** A paid plan of the catalog (Admin → Planos). */
export type CheckoutPlan = string;
/** `card` and `pix_auto` charge by themselves; `pix_key` and `manual` are paid by hand. */
export interface RenewalInfo {
  planSlug: string; cycle: "monthly" | "annual"; dueDate: string; amountCents: number;
  method: "card" | "pix_auto" | "pix_key" | "manual"; graceDays: number; renewable: boolean;
}
/** `pix_key`: static QR to the platform account key, confirmed by the platform (usually within a business day). */
export type PaymentMethod = "pix" | "card" | "pix_key";
export type Payer = { name: string; taxID: string; email: string; phone: string };
export type PurchaseRequest =
  /** `couponCode`: Admin → Cupons; valid on the annual plan or Pix to the account key. */
  | { kind: "plan"; planSlug: CheckoutPlan; cycle: "monthly" | "annual"; method: PaymentMethod; customer?: Payer; couponCode?: string }
  | { kind: "avulso"; units: number; method: PaymentMethod; customer?: { name: string; taxID: string } };
/** What a coupon takes off a plan before paying. */
export interface CouponPreview { code: string; description: string | null; percentOff: number | null; amountOffCents: number | null; priceCents: number; discountCents: number; totalCents: number }
export interface PaymentStatus { id: string; status: "pending" | "paid" | "expired" | "failed"; kind: "plan" | "avulso"; units: number | null; planSlug: string | null; paidAt: string | null }
export type PurchaseResult =
  | { method: "card"; url: string }
  | { method: "pix"; brCode: string | null; qrCodeImage: string | null; paymentLinkUrl: string; expiresAt: string | null; paymentId?: string; static?: boolean; txid?: string; amountCents?: number };
type ScheduleWire = { id: string; type?: InvoiceSchedule["type"]; kind: InvoiceSchedule["kind"]; frequency: ScheduleFrequency | null; status: InvoiceSchedule["status"]; pause_reason: InvoiceSchedule["pauseReason"]; company_id: string; anchor_on: string; next_run_on: string | null; ends_on: string | null; attempts: number; last_run_on: string | null; invoice: Record<string, unknown>; pix_charge?: { due_days: number; send_email: boolean; remind: boolean } | null; created_at: string };
type ScheduleRunWire = { id: string; occurrence_on: string; ran_on: string; attempt: number; outcome: ScheduleRun["outcome"]; invoice_id: string | null; error_code: string | null; error_message: string | null; charge_status?: ScheduleRun["chargeStatus"]; charge_error?: string | null; created_at: string };
const adaptSchedule = (w: ScheduleWire): InvoiceSchedule => ({ id: w.id, type: w.type ?? "nfse", kind: w.kind, frequency: w.frequency, status: w.status, pauseReason: w.pause_reason, companyId: w.company_id, anchorOn: w.anchor_on, nextRunOn: w.next_run_on, endsOn: w.ends_on, attempts: w.attempts, lastRunOn: w.last_run_on, invoice: w.invoice, pixCharge: w.pix_charge ? { dueDays: w.pix_charge.due_days, sendEmail: w.pix_charge.send_email, remind: w.pix_charge.remind } : null, createdAt: w.created_at });
const adaptScheduleRun = (w: ScheduleRunWire): ScheduleRun => ({ id: w.id, occurrenceOn: w.occurrence_on, ranOn: w.ran_on, attempt: w.attempt, outcome: w.outcome, invoiceId: w.invoice_id, errorCode: w.error_code, errorMessage: w.error_message, chargeStatus: w.charge_status ?? null, chargeError: w.charge_error ?? null, createdAt: w.created_at });
/** What POST /invoices takes to create a schedule: the invoice body plus `options.type` SCHEDULE or RECURRING. */
/** What a substitute can change (the Sefin forbids changing the customer, the competence date and the amount for MEI and Simples Nacional). */
export interface SubstituteInvoiceInput { description: string; service?: { description?: string }; purchaseOrder?: string; notes?: string }
export interface CreateScheduleInput { companyId: string; amount: number; competenceDate: string; customer?: { name?: string; taxId?: string; email?: string; address?: { city?: string; state?: string }; foreign?: ForeignCustomer }; service?: { description?: string; code?: string; municipalityCode?: string }; deduction?: number; purchaseOrder?: string; notes?: string; options: { type: "SCHEDULE" | "RECURRING"; recurrence?: { frequency: ScheduleFrequency; endsOn?: string }; email?: { send: boolean }; pixCharge?: SchedulePixCharge } }
export interface UpdateScheduleInput { invoice?: Record<string, unknown>; endsOn?: string | null; frequency?: ScheduleFrequency; anchorOn?: string; pixCharge?: SchedulePixCharge | null }
export interface NfeScheduleWhen { firstDate: string; frequency?: ScheduleFrequency; endsOn?: string; pixCharge?: SchedulePixCharge }
export const schedules = {
  list: async (params: PageParams & { status?: InvoiceSchedule["status"]; type?: InvoiceSchedule["type"] } = {}, signal?: AbortSignal): Promise<Page<InvoiceSchedule>> => { const page = toPage(await request<ListBody<ScheduleWire>>(`/schedules${query(params)}`, { signal })); return { ...page, items: page.items.map(adaptSchedule) }; },
  get: async (id: string) => adaptSchedule(unwrap(await request<Envelope<ScheduleWire>>(`/schedules/${idPath(id)}`))),
  runs: async (id: string, params: PageParams = {}, signal?: AbortSignal): Promise<Page<ScheduleRun>> => { const page = toPage(await request<ListBody<ScheduleRunWire>>(`/schedules/${idPath(id)}/runs${query(params)}`, { signal })); return { ...page, items: page.items.map(adaptScheduleRun) }; },
  create: async (input: CreateScheduleInput, idempotencyKey?: string) => adaptSchedule(unwrap(await request<Envelope<ScheduleWire>>("/invoices", { ...json(input), ...(idempotencyKey ? { headers: { "idempotency-key": idempotencyKey } } : {}) }))),
  /** An NF-e that issues later: the same body as `createNfe`, the first date and how it repeats (`once` has no frequency). */
  createNfe: async (input: NfeCreateInput, when: NfeScheduleWhen, idempotencyKey: string) => {
    const options = { ...(when.frequency ? { type: "RECURRING", recurrence: { frequency: when.frequency, ...(when.endsOn ? { endsOn: when.endsOn } : {}) } } : { type: "SCHEDULE" }), ...(when.pixCharge ? { pixCharge: when.pixCharge } : {}) };
    return adaptSchedule(unwrap(await request<Envelope<ScheduleWire>>("/invoices", { ...json({ type: "nfe", ...input, competenceDate: when.firstDate, options }), headers: { "idempotency-key": idempotencyKey } })));
  },
  update: async (id: string, patch: UpdateScheduleInput) => adaptSchedule(unwrap(await request<Envelope<ScheduleWire>>(`/schedules/${idPath(id)}`, json(patch, "PATCH")))),
  pause: async (id: string) => adaptSchedule(unwrap(await request<Envelope<ScheduleWire>>(`/schedules/${idPath(id)}/pause`, json({})))),
  resume: async (id: string) => adaptSchedule(unwrap(await request<Envelope<ScheduleWire>>(`/schedules/${idPath(id)}/resume`, json({})))),
  cancel: async (id: string) => adaptSchedule(unwrap(await request<Envelope<ScheduleWire>>(`/schedules/${idPath(id)}/cancel`, json({})))),
};
export const serviceFavorites = {
  list: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<ServiceFavorite[]>>(`/companies/${idPath(companyId)}/service-favorites`, { signal })),
  create: async (companyId: string, input: ServiceFavoriteInput) => unwrap(await request<Envelope<ServiceFavorite>>(`/companies/${idPath(companyId)}/service-favorites`, json(input))),
  remove: async (companyId: string, id: string): Promise<void> => { await request<Envelope<{ deleted: true }>>(`/companies/${idPath(companyId)}/service-favorites/${idPath(id)}`, { method: "DELETE" }); },
};
/** NF-e issued to the company's CNPJ, read from the SEFAZ on the person's click or by the automatic search. */
export const fiscalEvents = {
  list: async (companyId: string, filter: FiscalEventFilter, page: number, signal?: AbortSignal) => unwrap(await request<Envelope<FiscalEventPage>>(`/companies/${idPath(companyId)}/fiscal-events${query({ ...filter, types: filter.types?.join(","), actionable: filter.actionable ? "true" : undefined, page: String(page), pageSize: "50" })}`, { signal })),
  /** The counters, and whether the company gets the daily summary by e-mail. */
  summary: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<FiscalEventSummary & { digest?: boolean }>>(`/companies/${idPath(companyId)}/fiscal-events/summary`, { signal })),
  /** Saúde da busca: the state of each reading and of the certificate. */
  health: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<FiscalEventsHealth>>(`/companies/${idPath(companyId)}/fiscal-events/health`, { signal })),
  setDigest: async (companyId: string, digest: boolean) => unwrap(await request<Envelope<{ digest: boolean }>>(`/companies/${idPath(companyId)}/fiscal-events/digest`, json({ digest }, "PUT"))),
};

/** CT-e de frete: read by NSU from the CT-e distribution of the Ambiente Nacional. */
export const freightNotes = {
  list: async (companyId: string, filter: FreightFilter, page: number, signal?: AbortSignal) => unwrap(await request<Envelope<FreightNotePage>>(`/companies/${idPath(companyId)}/freight-notes${query({ from: filter.from, to: filter.to, takerOnly: filter.takerOnly ? "true" : undefined, page: String(page), pageSize: "20" })}`, { signal })),
  sync: async (companyId: string) => unwrap(await request<Envelope<{ state: FreightSyncState; received: number; waited: boolean }>>(`/companies/${idPath(companyId)}/freight-notes/sync`, { method: "POST" })),
  setAutoSync: async (companyId: string, autoSync: boolean) => unwrap(await request<Envelope<FreightSyncState>>(`/companies/${idPath(companyId)}/freight-notes/auto-sync`, json({ autoSync }, "PUT"))),
  xml: (companyId: string, noteId: string) => request<Blob>(`/companies/${idPath(companyId)}/freight-notes/${idPath(noteId)}/xml`, {}, true),
  eventXml: (companyId: string, eventId: string) => request<Blob>(`/companies/${idPath(companyId)}/freight-notes/events/${idPath(eventId)}/xml`, {}, true),
};

/** NFS-e recebidas: read from what the portal sync stored; nothing here asks the portal. */
export const receivedNfse = {
  list: async (companyId: string, filter: ReceivedNfseFilter, page: number, signal?: AbortSignal) => unwrap(await request<Envelope<ReceivedNfsePage>>(`/companies/${idPath(companyId)}/received-nfse${query({ ...filter, page: String(page), pageSize: "20" })}`, { signal })),
  /** The XML of the note or of one of its events. */
  xml: (companyId: string, documentId: string) => request<Blob>(`/companies/${idPath(companyId)}/received-nfse/${idPath(documentId)}/xml`, {}, true),
};

export const purchaseNotes = {
  list: async (companyId: string, page: number, signal?: AbortSignal) => unwrap(await request<Envelope<PurchaseNotePage>>(`/companies/${idPath(companyId)}/purchase-notes${query({ page: String(page), pageSize: "20" })}`, { signal })),
  sync: async (companyId: string) => unwrap(await request<Envelope<PurchaseNoteSyncOutcome>>(`/companies/${idPath(companyId)}/purchase-notes/sync`, { method: "POST" })),
  /** Reads one NSU again (consNSU); counts in the 20 queries per hour of the SEFAZ. */
  recoverNsu: async (companyId: string, nsu: string) => unwrap(await request<Envelope<RecoverNsuOutcome>>(`/companies/${idPath(companyId)}/purchase-notes/recover-nsu`, json({ nsu }))),
  setAutoSync: async (companyId: string, autoSync: boolean) => unwrap(await request<Envelope<PurchaseNoteSyncState>>(`/companies/${idPath(companyId)}/purchase-notes/auto-sync`, json({ autoSync }, "PUT"))),
  setAutoRequestXml: async (companyId: string, autoRequestXml: boolean) => unwrap(await request<Envelope<PurchaseNoteSyncState>>(`/companies/${idPath(companyId)}/purchase-notes/auto-request-xml`, json({ autoRequestXml }, "PUT"))),
  queueXml: async (companyId: string, ids: string[]) => unwrap(await request<Envelope<{ queued: number; skipped: number }>>(`/companies/${idPath(companyId)}/purchase-notes/xml-queue`, json({ ids }))),
  /** Registers the Ciência da Operação at the SEFAZ (once) and asks for the full XML. */
  requestXml: async (companyId: string, noteId: string) => unwrap(await request<Envelope<{ note: PurchaseNote; pending: boolean }>>(`/companies/${idPath(companyId)}/purchase-notes/${idPath(noteId)}/request-xml`, { method: "POST" })),
  /** The conclusive answer to the SEFAZ, once per note: `reason` only for `not_done` (15 to 255 characters). */
  manifest: async (companyId: string, noteId: string, kind: PurchaseNoteManifestation, reason?: string) => unwrap(await request<Envelope<PurchaseNote>>(`/companies/${idPath(companyId)}/purchase-notes/${idPath(noteId)}/manifestation`, json(kind === "not_done" ? { kind, reason } : { kind }))),
  xml: (companyId: string, noteId: string) => request<Blob>(`/companies/${idPath(companyId)}/purchase-notes/${idPath(noteId)}/xml`, {}, true),
  /** "Devolver ao fornecedor": the devolução read from the full XML; nothing is saved or sent. */
  returnDraft: async (companyId: string, noteId: string, signal?: AbortSignal) => unwrap(await request<Envelope<PurchaseReturnDraft>>(`/companies/${idPath(companyId)}/purchase-notes/${idPath(noteId)}/return-draft`, { signal })),
  events: async (companyId: string, noteId: string, signal?: AbortSignal) => unwrap(await request<Envelope<PurchaseNoteEvent[]>>(`/companies/${idPath(companyId)}/purchase-notes/${idPath(noteId)}/events`, { signal })),
  eventXml: (companyId: string, eventId: string) => request<Blob>(`/companies/${idPath(companyId)}/purchase-notes/events/${idPath(eventId)}/xml`, {}, true),
  zip: (companyId: string, selection: { ids: string[] } | { from: string; to: string }) => request<Blob>(`/companies/${idPath(companyId)}/purchase-notes/zip${query("ids" in selection ? { ids: selection.ids.join(",") } : selection)}`, {}, true),
  /** The items of the note into the products: `dryRun` only previews, false saves. */
  importToProducts: async (companyId: string, noteId: string, markupPercent: number, dryRun: boolean, addToStock = false) => unwrap(await request<Envelope<ProductImportResult>>(`/companies/${idPath(companyId)}/purchase-notes/${idPath(noteId)}/import`, json({ markupPercent, dryRun, addToStock }))),
};

/** Saved products: the same favorites as the services, with `kind: "product"`. */
export const productFavorites = {
  list: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<ProductFavorite[]>>(`/companies/${idPath(companyId)}/service-favorites${query({ kind: "product" })}`, { signal })),
  save: async (companyId: string, input: ProductFavoriteInput) => unwrap(await request<Envelope<ProductFavorite>>(`/companies/${idPath(companyId)}/service-favorites`, json({ kind: "product", ...input }))),
  remove: async (companyId: string, id: string): Promise<void> => { await request<Envelope<{ deleted: true }>>(`/companies/${idPath(companyId)}/service-favorites/${idPath(id)}`, { method: "DELETE" }); },
  /** Sets the counted stock and the minimum (`quantity: null` stops tracking). */
  adjustStock: async (companyId: string, id: string, input: StockAdjustment) => unwrap(await request<Envelope<ProductFavorite>>(`/companies/${idPath(companyId)}/service-favorites/${idPath(id)}/stock`, json(input, "PUT"))),
  /** Sets the unit cost (null when unknown) and the selling price. */
  setPricing: async (companyId: string, id: string, input: { costPrice: number | null; unitPrice: number }) => unwrap(await request<Envelope<ProductFavorite>>(`/companies/${idPath(companyId)}/service-favorites/${idPath(id)}/pricing`, json(input, "PUT"))),
  /** What was on hand at the end of a day (YYYY-MM-DD); left out, the last 31/12. */
  inventory: async (companyId: string, date?: string, signal?: AbortSignal) => unwrap(await request<Envelope<Inventory>>(`/companies/${idPath(companyId)}/service-favorites/inventory${query({ date })}`, { signal })),
  stockMovements: async (companyId: string, id: string, signal?: AbortSignal) => unwrap(await request<Envelope<StockMovement[]>>(`/companies/${idPath(companyId)}/service-favorites/${idPath(id)}/stock-movements`, { signal })),
  /** Sends a product spreadsheet: with `dryRun` only the preview comes back, otherwise the valid rows are saved. */
  importSheet: async (companyId: string, file: File, dryRun: boolean): Promise<ProductImportResult> => {
    const body = new FormData();
    body.append("file", file);
    body.append("dryRun", dryRun ? "true" : "false");
    return unwrap(await request<Envelope<ProductImportResult>>(`/companies/${idPath(companyId)}/service-favorites/products/import`, { method: "POST", body }));
  },
  /** Sends purchase NF-e XMLs: their items become products, the price raised by `markupPercent`. */
  importXml: async (companyId: string, files: File[], markupPercent: number, dryRun: boolean, addToStock = false): Promise<ProductImportResult> => {
    const body = new FormData();
    for (const file of files) body.append("files", file);
    body.append("markupPercent", String(markupPercent));
    if (addToStock) body.append("addToStock", "true");
    body.append("dryRun", dryRun ? "true" : "false");
    return unwrap(await request<Envelope<ProductImportResult>>(`/companies/${idPath(companyId)}/service-favorites/products/import-xml`, { method: "POST", body }));
  },
};

export const productStructure = {
  /** Which products came from a size/colour grid and what each kit is made of. */
  get: async (companyId: string, signal?: AbortSignal) => unwrap(await request<Envelope<ProductStructure>>(`/companies/${idPath(companyId)}/product-structure`, { signal })),
  /** Makes one product per size and colour, copying the product's fiscal data and price. */
  createVariants: async (companyId: string, productId: string, input: { sizes: string[]; colors: string[] }) => unwrap(await request<Envelope<ProductVariant[]>>(`/companies/${idPath(companyId)}/product-structure/${idPath(productId)}/variants`, json(input))),
  /** Replaces what the kit is made of; an empty list stops it being a kit. */
  setKit: async (companyId: string, productId: string, items: Array<{ productId: string; quantity: number }>) => unwrap(await request<Envelope<KitComponent[]>>(`/companies/${idPath(companyId)}/product-structure/${idPath(productId)}/kit`, json({ items }, "PUT"))),
};

export const customers = {
  list: async (params: PageParams & { search?: string } = {}, signal?: AbortSignal): Promise<Page<SavedCustomer>> => toPage(await request<ListBody<SavedCustomer>>(`/customers${query(params)}`, { signal })),
  /** Null when the document was never saved (the API answers 404). */
  find: async (taxId: string, signal?: AbortSignal): Promise<SavedCustomer | null> => {
    try { return unwrap(await request<Envelope<SavedCustomer>>(`/customers/${idPath(taxId)}`, { signal })); }
    catch (cause) { if (cause instanceof ApiError && cause.status === 404) return null; throw cause; }
  },
  /** Public registry data of a CNPJ (name, city, UF) to prefill a new customer. Null when unknown or unavailable: never throws. */
  registry: async (cnpj: string, signal?: AbortSignal): Promise<CustomerRegistryInfo | null> => {
    try { return unwrap(await request<Envelope<CustomerRegistryInfo | null>>(`/customers/registry/${idPath(cnpj)}`, { signal })); }
    catch { return null; }
  },
  update: async (taxId: string, patch: CustomerPatch) => unwrap(await request<Envelope<SavedCustomer>>(`/customers/${idPath(taxId)}`, json(patch, "PATCH"))),
  remove: async (taxId: string): Promise<void> => { await request<Envelope<null>>(`/customers/${idPath(taxId)}`, { method: "DELETE" }); },
  /** Sends a customer spreadsheet: with `dryRun` only the preview comes back, otherwise the valid rows are saved. */
  importSheet: async (file: File, dryRun: boolean): Promise<CustomerImportResult> => {
    const body = new FormData();
    body.append("file", file);
    body.append("dryRun", dryRun ? "true" : "false");
    return unwrap(await request<Envelope<CustomerImportResult>>("/customers/import", { method: "POST", body }));
  },
};
export const webhooks = {
  list: async (params: PageParams = {}) => toPage(await request<ListBody<WebhookEndpoint>>(`/webhooks${query(params)}`)),
  create: async (data: { url: string; events: WebhookEvent[] }) => unwrap(await request<Envelope<WebhookEndpoint>>("/webhooks", json(data))),
  delete: async (id: string) => unwrap(await request<Envelope<{ deleted: boolean }>>(`/webhooks/${idPath(id)}`, { method: "DELETE" })),
  test: async (id: string) => unwrap(await request<Envelope<{ sent: boolean; statusCode?: number | null; error?: string }>>(`/webhooks/${idPath(id)}/test`, { method: "POST" })),
  deliveries: async (params: WebhookDeliveriesQuery = {}) => toPage(await request<ListBody<WebhookDelivery>>(`/webhooks/deliveries${query(params)}`)),
  deliveryStats: async (hours = 24, environment = "live") => unwrap(await request<Envelope<DeliveryStats>>(`/webhooks/deliveries/stats${query({ hours, environment })}`)),
  retryDelivery: async (id: string) => unwrap(await request<Envelope<{ retried: boolean }>>(`/webhooks/deliveries/${idPath(id)}/retry`, { method: "POST" })),
};
export interface IntegrationProvider { id: string; name: string; version: string; credentialFields: { key: string; label: string; secret: boolean; generate?: boolean; inWebhookUrl?: boolean; optional?: boolean; afterUrl?: boolean; options?: string[] }[]; webhookInstructions: { pt: string; en: string }; webhookEvents?: string[]; supportedFlows: string[] }
export type IntegrationConnectionState = "draft" | "active" | "paused" | "reauth_required" | "disconnected";
export interface IntegrationConnection { id: string; provider: string; environment: "test" | "live"; companyId: string; state: IntegrationConnectionState; externalAccountId: string | null; activeFrom: string | null; webhookUrl: string; createdAt: string;
  /** Only in the create response: secrets the client must paste into the platform. */
  secrets?: Record<string, string> }
export interface IntegrationSale {
  id: string; connectionId?: string; provider?: string; environment?: "test" | "live"; operationKey: string; commercialState: "pending" | "paid" | "refunded" | "disputed" | "canceled"; fiscalStatus: "none" | "blocked" | "needs_attention" | "submitted";
  blockReason: string | null; amountCents: number; currency: string; customer: { name: string | null; email: string | null; taxId: string | null; taxIdMasked: boolean; address?: SaleAddress } | null;
  paidAt: string | null; invoiceId: string | null; createdAt: string; updatedAt: string;
}
export interface SaleAddress { street?: string; city?: string; state?: string; zip?: string; country?: string; municipalityCode?: string }
export interface IntegrationSaleDetail extends IntegrationSale { service: { code: string | null; description: string | null }; lastError: string | null; sendEmail: boolean }
export interface ResolveSaleInput { customer?: { name?: string; taxId: string; email?: string; address?: SaleAddress }; service?: { code?: string; description?: string }; sendEmail?: boolean }
export interface IntegrationRuleInput { externalProductId?: string | null; service: { description?: string; code?: string }; sendEmail: boolean; allowAnonymousCustomer?: boolean; cancelOnRefund?: boolean }
export interface IntegrationRule { id: string; externalProductId: string | null; service: { description?: string; code?: string }; sendEmail: boolean; allowAnonymousCustomer: boolean; cancelOnRefund: boolean }
export interface IntegrationEvent { id: string; deliveryId: string; externalType: string; state: "received" | "processing" | "retry_pending" | "processed" | "ignored" | "needs_attention" | "dead"; attempts: number; lastError: string | null; operationId: string | null; createdAt: string }
export interface CreateIntegrationInput { provider: string; companyId: string; environment: "test" | "live"; credentials: Record<string, string>; activeFrom?: string }
export const integrations = {
  providers: async () => unwrap(await request<Envelope<IntegrationProvider[]>>("/integrations/providers")),
  list: async () => unwrap(await request<Envelope<IntegrationConnection[]>>("/integrations/connections")),
  create: async (data: CreateIntegrationInput) => unwrap(await request<Envelope<IntegrationConnection>>("/integrations/connections", json(data))),
  get: async (id: string) => unwrap(await request<Envelope<IntegrationConnection>>(`/integrations/connections/${idPath(id)}`)),
  validate: async (id: string) => unwrap(await request<Envelope<IntegrationConnection>>(`/integrations/connections/${idPath(id)}/validate`, { method: "POST" })),
  updateCredentials: async (id: string, credentials: Record<string, string>) => unwrap(await request<Envelope<IntegrationConnection>>(`/integrations/connections/${idPath(id)}/credentials`, json({ credentials }, "PUT"))),
  activate: async (id: string) => unwrap(await request<Envelope<IntegrationConnection>>(`/integrations/connections/${idPath(id)}/activate`, { method: "POST" })),
  pause: async (id: string) => unwrap(await request<Envelope<IntegrationConnection>>(`/integrations/connections/${idPath(id)}/pause`, { method: "POST" })),
  disconnect: async (id: string) => unwrap(await request<Envelope<IntegrationConnection>>(`/integrations/connections/${idPath(id)}/disconnect`, { method: "POST" })),
  putRules: async (id: string, rules: IntegrationRuleInput[]) => unwrap(await request<Envelope<unknown[]>>(`/integrations/connections/${idPath(id)}/rules`, json({ rules }, "PUT"))),
  rules: async (id: string) => unwrap(await request<Envelope<IntegrationRule[]>>(`/integrations/connections/${idPath(id)}/rules`)),
  events: async (id: string, limit = 20) => unwrap(await request<Envelope<IntegrationEvent[]>>(`/integrations/connections/${idPath(id)}/events${query({ limit })}`)),
  sales: async (id: string, limit = 50) => unwrap(await request<Envelope<IntegrationSale[]>>(`/integrations/connections/${idPath(id)}/operations${query({ limit })}`)),
  pending: async (environment: "test" | "live", limit = 100) => unwrap(await request<Envelope<IntegrationSale[]>>(`/integrations/operations${query({ environment, limit })}`)),
  sale: async (saleId: string) => unwrap(await request<Envelope<IntegrationSaleDetail>>(`/integrations/operations/${idPath(saleId)}`)),
  resolve: async (saleId: string, data: ResolveSaleInput) => unwrap(await request<Envelope<{ outcome: { state: string; lastError?: string }; operation: IntegrationSale }>>(`/integrations/operations/${idPath(saleId)}/resolve`, json(data))),
  ignore: async (saleId: string, reason: string) => unwrap(await request<Envelope<IntegrationSale>>(`/integrations/operations/${idPath(saleId)}/ignore`, json({ reason }))),
  completeCustomer: async (saleId: string, data: { taxId: string; name?: string; email?: string }) => unwrap(await request<Envelope<IntegrationSale>>(`/integrations/operations/${idPath(saleId)}/customer`, json(data, "PATCH"))),
  retry: async (saleId: string) => unwrap(await request<Envelope<{ state: string; lastError?: string }>>(`/integrations/operations/${idPath(saleId)}/retry`, { method: "POST" })),
};
export interface Member { id: string; email: string; name: string; role: string; createdAt: string }
export interface InviteResult { id: string; email: string; name: string; role: string; expiresAt: string; createdAt: string; expired?: boolean }
export type Invitation = InviteResult
export interface InvitationPreview { role: string; invitedBy: string }
export const members = {
  list: async (params: PageParams = {}) => toPage(await request<ListBody<Member>>(`/auth/members${query(params)}`)),
  invite: async (data: { name: string; email: string; role: string }) => unwrap(await request<Envelope<InviteResult>>("/auth/invite", json(data))),
  remove: async (id: string) => unwrap(await request<Envelope<{ deleted: boolean }>>(`/auth/members/${idPath(id)}`, { method: "DELETE" })),
};
export const invitations = {
  list: async () => unwrap(await request<Envelope<Invitation[]>>("/auth/invitations")),
  resend: async (id: string) => unwrap(await request<Envelope<Invitation>>(`/auth/invitations/${idPath(id)}/resend`, { method: "POST" })),
  revoke: async (id: string) => unwrap(await request<Envelope<{ revoked: boolean }>>(`/auth/invitations/${idPath(id)}`, { method: "DELETE" })),
  preview: async (token: string) => unwrap(await request<Envelope<InvitationPreview>>("/auth/invitations/preview", json({ token }))),
  accept: async (token: string) => unwrap(await request<Envelope<{ tenantId: string; role: string }>>("/auth/invitations/accept", json({ token }))),
};
export interface McpConsentContext {
  client: { id: string; name: string };
  redirect_host: string;
  scopes: { name: string; description: string }[];
  /** Extra permissions, offered unchecked. Absent on an older API. */
  optional_scopes?: { name: string; description: string }[];
  tenants: { id: string; name: string; allowed_scopes: string[]; allowed_optional_scopes?: string[] }[];
}
export interface McpConsentParams { client_id: string; redirect_uri: string; scope?: string; state: string; code_challenge: string; code_challenge_method: string }
export interface McpConnection {
  id: string; tenant_id: string; tenant_name: string; client_name: string; scopes: string[]; granted_at: string; last_used_at: string | null;
  environment: "test" | "live"; tool_calls: number; invoices_issued: number; revoked: boolean; mine: boolean; owner_email: string | null;
}
export const mcp = {
  consentContext: async (params: McpConsentParams, signal?: AbortSignal) => unwrap(await request<Envelope<McpConsentContext>>(`/mcp/consent${query(params)}`, { signal })),
  decide: async (params: McpConsentParams, decision: "allow" | "deny", tenantId?: string, environment?: "test" | "live", scopes?: string[]) => unwrap(await request<Envelope<{ redirect_url: string }>>("/mcp/consent", json({ ...params, ...(scopes ? { scope: scopes.join(" ") } : {}), decision, ...(tenantId ? { tenant_id: tenantId } : {}), ...(environment ? { environment } : {}) }))),
  connections: async (params: PageParams = {}, signal?: AbortSignal) => toPage(await request<ListBody<McpConnection>>(`/mcp/connections${query(params)}`, { signal })),
  revoke: async (id: string) => unwrap(await request<Envelope<{ revoked: boolean }>>(`/mcp/connections/${idPath(id)}`, { method: "DELETE" })),
};

type ImportWire = { id: string; status: ImportJob["status"]; file_name: string; company_id: string | null; error_code: string | null; rows_expected: number | null; unknown_columns?: string[]; emit_started_at: string | null; emit_finished_at: string | null; created_at: string; counters: Omit<ImportJob["counters"], "awaitingCredits" | "validAmount" | "awaitingAmount" | "authorizedAmount" | "pendingAmount" | "failedAmount"> & { awaiting_credits: number; valid_amount: number; awaiting_amount: number; authorized_amount?: number; pending_amount?: number; failed_amount?: number } };
type ImportRowWire = { line: number; data: Record<string, unknown>; status: ImportRow["status"]; error_code: string | null; error_message: string | null; invoice_id: string | null };
// The amounts while issuing came later: an older API without them reads as zero.
const adaptCounters = ({ awaiting_credits, valid_amount, awaiting_amount, authorized_amount, pending_amount, failed_amount, ...rest }: ImportWire["counters"]): ImportJob["counters"] => ({ ...rest, awaitingCredits: awaiting_credits, validAmount: valid_amount, awaitingAmount: awaiting_amount, authorizedAmount: authorized_amount ?? 0, pendingAmount: pending_amount ?? 0, failedAmount: failed_amount ?? 0 });
const adaptImport = (w: ImportWire): ImportJob => ({ id: w.id, status: w.status, fileName: w.file_name, companyId: w.company_id, errorCode: w.error_code, rowsExpected: w.rows_expected, unknownColumns: w.unknown_columns ?? [], emitStartedAt: w.emit_started_at, emitFinishedAt: w.emit_finished_at, createdAt: w.created_at, counters: adaptCounters(w.counters) });
const adaptImportRow = (w: ImportRowWire): ImportRow => ({ line: w.line, data: w.data, status: w.status, errorCode: w.error_code, errorMessage: w.error_message, invoiceId: w.invoice_id });
export const imports = {
  /** Sends the spreadsheet; the answer is the import to follow, still being read. */
  start: async (file: File, companyId?: string): Promise<ImportStart> => {
    const body = new FormData();
    body.append("file", file);
    if (companyId) body.append("companyId", companyId);
    const d = unwrap(await request<Envelope<{ id: string; status: ImportStatus; duplicate_of: string | null }>>("/imports", { method: "POST", body }));
    return { id: d.id, status: d.status, duplicateOf: d.duplicate_of };
  },
  /** The newest imports, with counters, so one can be picked up again later. */
  list: async (limit = 10, signal?: AbortSignal) => unwrap(await request<Envelope<ImportWire[]>>(`/imports${query({ limit })}`, { signal })).map(adaptImport),
  get: async (id: string, signal?: AbortSignal) => adaptImport(unwrap(await request<Envelope<ImportWire>>(`/imports/${idPath(id)}`, { signal }))),
  rows: async (id: string, params: PageParams & { status?: ImportRow["status"] } = {}, signal?: AbortSignal): Promise<Page<ImportRow>> => { const page = toPage(await request<ListBody<ImportRowWire>>(`/imports/${idPath(id)}/rows${query(params)}`, { signal })); return { ...page, items: page.items.map(adaptImportRow) }; },
  updateRow: async (id: string, line: number, item: Record<string, unknown>) => adaptImportRow(unwrap(await request<Envelope<ImportRowWire>>(`/imports/${idPath(id)}/rows/${line}`, json({ item }, "PATCH")))),
  emit: async (id: string, options: { sendEmail?: boolean } = {}) => adaptImport(unwrap(await request<Envelope<ImportWire>>(`/imports/${idPath(id)}/emit`, json(options.sendEmail ? { sendEmail: true } : {})))),
  discard: (id: string) => request<null>(`/imports/${idPath(id)}`, { method: "DELETE" }),
  errorsCsv: (id: string) => request<Blob>(`/imports/${idPath(id)}/errors.csv`, {}, true),
  template: () => request<Blob>("/imports/template", {}, true),
};
