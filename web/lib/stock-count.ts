import type { ProductFavorite } from "@/lib/types";

/** Counted quantity per product id, as typed or scanned during a stock count. */
export type StockCount = Record<string, number>;

export const COUNT_MAX = 999_999_999;

/** The product a scanned or typed code points to: GTIN first, then the internal code (any case). */
export function findByCode(products: readonly ProductFavorite[], raw: string): ProductFavorite | null {
  const code = raw.trim();
  if (!code) return null;
  const digits = code.replace(/\D/g, "");
  const byGtin = digits.length >= 8 && digits === code ? products.find((p) => p.gtin && p.gtin.replace(/^0+/, "") === digits.replace(/^0+/, "")) : undefined;
  return byGtin ?? products.find((p) => p.code.toLowerCase() === code.toLowerCase()) ?? null;
}

/** Adds to (or, with a negative step, takes from) the counted quantity, never below zero. */
export function addToCount(count: StockCount, productId: string, step: number): StockCount {
  const next = Math.min(COUNT_MAX, Math.max(0, round4((count[productId] ?? 0) + step)));
  return { ...count, [productId]: next };
}

export function setCount(count: StockCount, productId: string, value: number | null): StockCount {
  const next = { ...count };
  if (value === null || Number.isNaN(value)) delete next[productId];
  else next[productId] = Math.min(COUNT_MAX, Math.max(0, round4(value)));
  return next;
}

export interface CountRow {
  product: ProductFavorite;
  /** On hand per the system; null when the product does not track stock yet. */
  system: number | null;
  counted: number;
  /** counted − system (counted when the system had nothing). */
  difference: number;
}

/** One row per counted product, the biggest differences first. */
export function countRows(products: readonly ProductFavorite[], count: StockCount): CountRow[] {
  return products
    .filter((p) => count[p.id] !== undefined)
    .map((product) => {
      const system = product.stockQuantity ?? null;
      const counted = count[product.id];
      return { product, system, counted, difference: round4(counted - (system ?? 0)) };
    })
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference) || a.product.description.localeCompare(b.product.description));
}

/** Kept on the stock movement, so the product history says where the change came from (≤ 200 chars). */
export function countNote(date: string, row: CountRow): string {
  const system = row.system === null ? "sem controle" : String(row.system);
  return `Inventário ${date}: sistema ${system}, contado ${row.counted}`.slice(0, 200);
}

/** Semicolon CSV (opens in Excel in Portuguese) of the count, before or after applying it. */
export function countCsv(rows: readonly CountRow[]): string {
  const cell = (value: string | number | null) => {
    const text = value === null ? "" : String(value).replace(".", ",");
    return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [
    ["Código", "GTIN", "Descrição", "Unidade", "Sistema", "Contado", "Diferença"],
    ...rows.map((r) => [r.product.code, r.product.gtin, r.product.description, r.product.unit, r.system, r.counted, r.difference]),
  ];
  return `\uFEFF${lines.map((line) => line.map((v) => cell(v as string | number | null)).join(";")).join("\r\n")}\r\n`;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** A count split by place (loja, depósito, prateleira…): each sector keeps its own quantities. */
export interface CountDraft {
  /** The sector being counted on this device. */
  sector: string;
  sectors: Record<string, StockCount>;
}

export const DEFAULT_SECTOR = "Geral";
export const SECTOR_MAX = 40;
export const SECTORS_MAX = 50;

const isCount = (value: unknown): value is StockCount =>
  !!value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0);

/** Reads the saved draft; the older one, a single count without sectors, becomes the sector "Geral". */
export function readCountDraft(raw: unknown): CountDraft {
  if (raw && typeof raw === "object" && "sectors" in raw) {
    const value = raw as { sector?: unknown; sectors?: unknown };
    const sectors: Record<string, StockCount> = {};
    if (value.sectors && typeof value.sectors === "object")
      for (const [name, count] of Object.entries(value.sectors)) if (isCount(count) && name.trim()) sectors[name.slice(0, SECTOR_MAX)] = count;
    const names = Object.keys(sectors);
    const sector = typeof value.sector === "string" && value.sector.trim() ? value.sector.slice(0, SECTOR_MAX) : names[0] ?? DEFAULT_SECTOR;
    return { sector, sectors: { ...sectors, [sector]: sectors[sector] ?? {} } };
  }
  return { sector: DEFAULT_SECTOR, sectors: { [DEFAULT_SECTOR]: isCount(raw) ? raw : {} } };
}

/** All sectors summed per product: what the system is compared with and what is applied. */
export function mergedCount(draft: CountDraft): StockCount {
  const total: StockCount = {};
  for (const count of Object.values(draft.sectors))
    for (const [id, quantity] of Object.entries(count)) total[id] = round4((total[id] ?? 0) + quantity);
  return total;
}

/** "Loja 3 · Depósito 5" for one product, only the sectors that counted it. */
export function sectorBreakdown(draft: CountDraft, productId: string): { sector: string; quantity: number }[] {
  return Object.entries(draft.sectors)
    .filter(([, count]) => count[productId] !== undefined)
    .map(([sector, count]) => ({ sector, quantity: count[productId] }));
}

/** Switches to a sector, creating it empty when new. */
export function chooseSector(draft: CountDraft, name: string): CountDraft {
  const sector = name.trim().slice(0, SECTOR_MAX) || DEFAULT_SECTOR;
  if (!draft.sectors[sector] && Object.keys(draft.sectors).length >= SECTORS_MAX) return draft;
  return { sector, sectors: { ...draft.sectors, [sector]: draft.sectors[sector] ?? {} } };
}

/** Removes a sector and its quantities; at least one sector always remains. */
export function removeSector(draft: CountDraft, name: string): CountDraft {
  const { [name]: _removed, ...rest } = draft.sectors;
  void _removed;
  const names = Object.keys(rest);
  if (names.length === 0) return { sector: DEFAULT_SECTOR, sectors: { [DEFAULT_SECTOR]: {} } };
  return { sector: draft.sector === name ? names[0] : draft.sector, sectors: rest };
}

/** The file one person sends to whoever applies the count: one sector, the person and the codes to match on another device. */
export interface CountFile {
  kind: "rgnotas-stock-count";
  version: 1;
  companyId: string;
  sector: string;
  person: string;
  exportedAt: string;
  items: { productId: string; code: string; gtin: string | null; quantity: number }[];
}

export function countFile(companyId: string, sector: string, person: string, count: StockCount, products: readonly ProductFavorite[], now: Date = new Date()): CountFile {
  const byId = new Map(products.map((p) => [p.id, p]));
  return {
    kind: "rgnotas-stock-count",
    version: 1,
    companyId,
    sector,
    person: person.trim().slice(0, 60),
    exportedAt: now.toISOString(),
    items: Object.entries(count).map(([productId, quantity]) => ({ productId, code: byId.get(productId)?.code ?? "", gtin: byId.get(productId)?.gtin ?? null, quantity })),
  };
}

export type CountFileError = "invalid" | "other_company";

/**
 * Adds a received file to the draft as its own sector ("Depósito — Ana"), so nobody's count overwrites another.
 * Products are matched by id, then by GTIN or code; the ones not in the catalog are counted as skipped.
 */
export function importCountFile(draft: CountDraft, raw: unknown, companyId: string, products: readonly ProductFavorite[]): { draft: CountDraft; sector: string; added: number; skipped: number } | { error: CountFileError } {
  const file = raw as Partial<CountFile> | null;
  if (!file || file.kind !== "rgnotas-stock-count" || file.version !== 1 || !Array.isArray(file.items) || typeof file.sector !== "string") return { error: "invalid" };
  if (file.companyId !== companyId) return { error: "other_company" };
  const ids = new Set(products.map((p) => p.id));
  const count: StockCount = {};
  let skipped = 0;
  for (const item of file.items) {
    const quantity = Number(item?.quantity);
    if (!Number.isFinite(quantity) || quantity < 0) { skipped += 1; continue; }
    const id = item && ids.has(item.productId) ? item.productId : (findByCode(products, item?.gtin ?? "") ?? findByCode(products, item?.code ?? ""))?.id;
    if (!id) { skipped += 1; continue; }
    count[id] = Math.min(COUNT_MAX, round4((count[id] ?? 0) + quantity));
  }
  const base = [file.sector.trim() || DEFAULT_SECTOR, typeof file.person === "string" ? file.person.trim() : ""].filter(Boolean).join(" — ").slice(0, SECTOR_MAX);
  let sector = base;
  for (let n = 2; draft.sectors[sector] && Object.keys(draft.sectors[sector]).length > 0; n += 1) sector = `${base.slice(0, SECTOR_MAX - 4)} (${n})`;
  return { draft: { sector: draft.sector, sectors: { ...draft.sectors, [sector]: count } }, sector, added: Object.keys(count).length, skipped };
}
