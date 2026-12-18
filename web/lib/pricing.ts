import type { ProductFavorite } from "./types";

/**
 * The margin of a product over its selling price, in percent with one decimal ((price - cost) / price).
 * Null when the cost is unknown or the price is zero. Negative when it sells below cost.
 */
export function marginPercent(product: Pick<ProductFavorite, "costPrice" | "unitPrice">): number | null {
  if (product.costPrice == null || !(product.unitPrice > 0)) return null;
  return Math.round(((product.unitPrice - product.costPrice) / product.unitPrice) * 1000) / 10;
}

/** The selling price that gives a margin (in percent) over a cost, rounded to cents. Null for a margin of 100% or more. */
export function priceForMargin(cost: number, margin: number): number | null {
  if (!(margin < 100) || cost < 0) return null;
  return Math.round((cost / (1 - margin / 100)) * 100) / 100;
}
