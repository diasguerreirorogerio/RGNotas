import type { CartLine } from "./pos";

/**
 * Caixa resiliente: what the quick sale keeps in this browser so it keeps working when the internet drops.
 * Only the catalog, the price rules, the company list and the open cart: never a note, a key or a token.
 * Nothing here issues a note: the NFC-e is signed by the server, so it only goes out once the connection is back.
 */
const PREFIX = "rgnotas.pos.cache.";
const VERSION = 1;

interface Snapshot<T> { v: number; savedAt: string; data: T }

export const posCacheKey = {
  companies: (environment: string) => `${PREFIX}companies:${environment}`,
  products: (companyId: string) => `${PREFIX}products:${companyId}`,
  rules: (companyId: string) => `${PREFIX}rules:${companyId}`,
  cart: (companyId: string) => `${PREFIX}cart:${companyId}`,
  /** The idempotency key of a sale whose sending failed for lack of connection: a retry after a reload reuses it. */
  pendingKey: (companyId: string) => `${PREFIX}pending-key:${companyId}`,
};

export interface PendingSaleKey { body: string; value: string }

export function readPendingKey(companyId: string): PendingSaleKey | null {
  const saved = readSnapshot<PendingSaleKey>(posCacheKey.pendingKey(companyId));
  return saved && typeof saved.data?.body === "string" && typeof saved.data?.value === "string" ? saved.data : null;
}

export function savePendingKey(companyId: string, key: PendingSaleKey | null): void {
  if (key) saveSnapshot(posCacheKey.pendingKey(companyId), key);
  else removeSnapshot(posCacheKey.pendingKey(companyId));
}

export function saveSnapshot<T>(key: string, data: T, now = new Date()): void {
  try { localStorage.setItem(key, JSON.stringify({ v: VERSION, savedAt: now.toISOString(), data } satisfies Snapshot<T>)); }
  catch { /* full or blocked storage: the screen still works online */ }
}

/** The data saved under `key` and when, or null when there is none (or it is from another version). */
export function readSnapshot<T>(key: string): { data: T; savedAt: string } | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null") as Snapshot<T> | null;
    return value && value.v === VERSION && typeof value.savedAt === "string" ? { data: value.data, savedAt: value.savedAt } : null;
  } catch { return null; }
}

export function removeSnapshot(key: string): void {
  try { localStorage.removeItem(key); } catch { /* blocked storage */ }
}

/** Removes everything the quick sale kept in this browser (on sign-out). */
export function clearPosCache(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); if (key?.startsWith(PREFIX)) keys.push(key); }
    for (const key of keys) localStorage.removeItem(key);
  } catch { /* blocked storage */ }
}

/** A cart read back from the browser: only well-formed lines with a positive quantity. */
export function readCart(companyId: string): CartLine[] {
  const saved = readSnapshot<unknown>(posCacheKey.cart(companyId));
  if (!saved || !Array.isArray(saved.data)) return [];
  return (saved.data as CartLine[]).filter((line) =>
    line && typeof line.productId === "string" && typeof line.description === "string"
    && typeof line.unitPrice === "number" && Number.isFinite(line.unitPrice) && line.unitPrice >= 0
    && typeof line.quantity === "number" && Number.isFinite(line.quantity) && line.quantity > 0);
}

export function saveCart(companyId: string, cart: CartLine[]): void {
  if (cart.length === 0) removeSnapshot(posCacheKey.cart(companyId));
  else saveSnapshot(posCacheKey.cart(companyId), cart);
}

/** Whether the browser says it is online; true where it cannot tell. */
export function readOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

export function subscribeOnline(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => { window.removeEventListener("online", onChange); window.removeEventListener("offline", onChange); };
}

/** A request that failed because the server could not be reached (no internet), not because it refused. */
export function isConnectionError(cause: unknown): boolean {
  return typeof cause === "object" && cause !== null && (cause as { status?: unknown }).status === 0;
}
