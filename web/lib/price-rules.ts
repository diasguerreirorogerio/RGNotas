import type { CartLine } from "./pos";

/** Atacado (a lower price from a quantity on) and a promotional price between two days, of one product. */
export interface PriceRule {
  productId: string;
  /** Decimal text; null with no atacado. */
  wholesalePrice: string | null;
  wholesaleMinQuantity: string | null;
  promoPrice: string | null;
  /** `YYYY-MM-DD`, both inclusive. */
  promoStartsOn: string | null;
  promoEndsOn: string | null;
}

export type PriceKind = "list" | "wholesale" | "promo";

/** Today (`YYYY-MM-DD`) in São Paulo time. */
export const todayInSaoPaulo = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** True while the promotion runs on `today` (both days inclusive). */
export function promoRunning(rule: PriceRule | undefined, today: string): boolean {
  return Boolean(rule?.promoPrice && rule.promoStartsOn && rule.promoEndsOn && rule.promoStartsOn <= today && today <= rule.promoEndsOn);
}

/**
 * The price of one unit for this quantity today: the lowest of the list price, the promotion (while it
 * runs) and the atacado (from its minimum quantity on). A rule never raises the price.
 */
export function priceFor(listPrice: number, rule: PriceRule | undefined, quantity: number, today: string): { price: number; kind: PriceKind } {
  let best: { price: number; kind: PriceKind } = { price: listPrice, kind: "list" };
  if (rule && promoRunning(rule, today)) {
    const promo = Number(rule.promoPrice);
    if (promo < best.price) best = { price: promo, kind: "promo" };
  }
  if (rule?.wholesalePrice && rule.wholesaleMinQuantity && quantity >= Number(rule.wholesaleMinQuantity)) {
    const wholesale = Number(rule.wholesalePrice);
    if (wholesale < best.price) best = { price: wholesale, kind: "wholesale" };
  }
  return best;
}

/** A cart line with the price the rules give it, and its list price to show beside. */
export type PricedLine = CartLine & { listPrice: number; priceKind: PriceKind };

/** The cart as it is sold: each line at the price its rule gives for its quantity today. */
export function applyPriceRules(cart: CartLine[], rules: ReadonlyMap<string, PriceRule>, today: string): PricedLine[] {
  return cart.map((line) => {
    const { price, kind } = priceFor(line.unitPrice, rules.get(line.productId), line.quantity, today);
    return { ...line, unitPrice: price, listPrice: line.unitPrice, priceKind: kind };
  });
}
