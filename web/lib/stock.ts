import type { ProductFavorite } from "./types";

/** The most the API takes as a quantity. */
export const STOCK_MAX = 99_999_999_999;

/** True when a tracked product is at or below its minimum. */
export function isLowStock(product: Pick<ProductFavorite, "stockQuantity" | "stockMin">): boolean {
  return product.stockQuantity != null && product.stockMin != null && product.stockQuantity <= product.stockMin;
}

/**
 * A quantity the person typed ("12", "12,5", "1.234,5"): null when it is empty, NaN when it is not
 * a number from 0 up with up to 4 decimals.
 */
export function parseQuantity(text: string): number | null {
  const raw = text.trim();
  if (raw === "") return null;
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  if (!/^\d+(\.\d{1,4})?$/.test(normalized)) return Number.NaN;
  const value = Number(normalized);
  return value <= STOCK_MAX ? value : Number.NaN;
}

/** A quantity as the person reads it (up to 4 decimals, no trailing zeros). */
export function formatQuantity(value: number, locale: string): string {
  return new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { maximumFractionDigits: 4 }).format(value);
}

/** A quantity as an input shows it. */
export function quantityInput(value: number | null | undefined, locale: string): string {
  if (value == null) return "";
  const text = String(Math.round(value * 10_000) / 10_000);
  return locale === "pt" ? text.replace(".", ",") : text;
}
