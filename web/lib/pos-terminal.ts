import { cleanTaxId } from "./masks";
import type { NfceCardInput } from "./nfe";

/**
 * The card machine or Pix terminal of this counter, kept only in this browser: the CNPJ of the
 * acquirer, the CNPJ of who receives (usually the company) and the terminal id. Goiás asks for
 * them in the integrated payment of the NFC-e; elsewhere they are optional.
 */
export interface PosTerminal { acquirerCnpj: string; receiverCnpj: string; terminalId: string }

const KEY = "rgnotas.pos.terminal";
const EMPTY: PosTerminal = { acquirerCnpj: "", receiverCnpj: "", terminalId: "" };
const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cached: PosTerminal = EMPTY;

export function readPosTerminal(): PosTerminal {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === cachedRaw) return cached;
    cachedRaw = raw;
    const parsed = raw ? (JSON.parse(raw) as Partial<PosTerminal>) : {};
    cached = { acquirerCnpj: parsed.acquirerCnpj ?? "", receiverCnpj: parsed.receiverCnpj ?? "", terminalId: parsed.terminalId ?? "" };
    return cached;
  } catch { return EMPTY; }
}

export function savePosTerminal(terminal: PosTerminal): void {
  try {
    const empty = !terminal.acquirerCnpj.trim() && !terminal.receiverCnpj.trim() && !terminal.terminalId.trim();
    if (empty) localStorage.removeItem(KEY); else localStorage.setItem(KEY, JSON.stringify(terminal));
  } catch { /* blocked storage: typed again next time */ }
  listeners.forEach((listener) => listener());
}

export function subscribePosTerminal(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const emptyPosTerminal = (): PosTerminal => ({ ...EMPTY });

/**
 * The `card` of a card or Pix sale: the terminal of this counter plus the authorization and brand of
 * this sale. With the acquirer CNPJ and the authorization it is an integrated payment (`tpIntegra` 1).
 * Nothing typed and nothing saved: no card (the API adds the minimal one).
 */
export function posCard(terminal: PosTerminal, sale: { auth: string; brand: string }): NfceCardInput | undefined {
  const cnpj = cleanTaxId(terminal.acquirerCnpj);
  const receiver = cleanTaxId(terminal.receiverCnpj);
  const id = terminal.terminalId.trim();
  const auth = sale.auth.trim();
  const brand = sale.brand.trim();
  if (!cnpj && !receiver && !id && !auth && !brand) return undefined;
  return {
    tpIntegra: cnpj && auth ? 1 : 2,
    ...(cnpj ? { cnpj } : {}), ...(brand ? { tBand: brand } : {}), ...(auth ? { cAut: auth } : {}),
    ...(receiver ? { cnpjReceb: receiver } : {}), ...(id ? { idTermPag: id } : {}),
  };
}
