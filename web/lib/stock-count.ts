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
