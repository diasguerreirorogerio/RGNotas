import { describe, expect, it } from "vitest";
import type { CartLine } from "@/lib/pos";
import { applyPriceRules, priceFor, promoRunning, todayInSaoPaulo, type PriceRule } from "@/lib/price-rules";

const rule = (over: Partial<PriceRule> = {}): PriceRule => ({ productId: "p1", wholesalePrice: null, wholesaleMinQuantity: null, promoPrice: null, promoStartsOn: null, promoEndsOn: null, ...over });
const line = (over: Partial<CartLine> = {}): CartLine => ({ productId: "p1", code: "A", gtin: null, description: "Arroz", ncm: "10063021", cest: null, cfop: "5102", unit: "UN", unitPrice: 25, quantity: 1, csosn: null, ...over });

describe("price rules", () => {
  it("runs the promotion between its days, both included", () => {
    const promo = rule({ promoPrice: "19.9", promoStartsOn: "2026-12-20", promoEndsOn: "2026-12-24" });
    expect(promoRunning(promo, "2026-12-19")).toBe(false);
    expect(promoRunning(promo, "2026-12-20")).toBe(true);
    expect(promoRunning(promo, "2026-12-24")).toBe(true);
    expect(promoRunning(promo, "2026-12-25")).toBe(false);
  });

  it("takes the lowest price that applies, and never raises it", () => {
    const both = rule({ wholesalePrice: "22", wholesaleMinQuantity: "10", promoPrice: "20", promoStartsOn: "2026-12-20", promoEndsOn: "2026-12-24" });
    expect(priceFor(25, both, 9, "2026-12-01")).toEqual({ price: 25, kind: "list" });
    expect(priceFor(25, both, 10, "2026-12-01")).toEqual({ price: 22, kind: "wholesale" });
    expect(priceFor(25, both, 10, "2026-12-21")).toEqual({ price: 20, kind: "promo" });
    expect(priceFor(18, both, 10, "2026-12-21")).toEqual({ price: 18, kind: "list" });
    expect(priceFor(25, undefined, 100, "2026-12-21")).toEqual({ price: 25, kind: "list" });
  });

  it("prices each cart line by its own quantity and keeps the list price", () => {
    const rules = new Map([["p1", rule({ wholesalePrice: "22", wholesaleMinQuantity: "10" })]]);
    const [few, many] = [applyPriceRules([line({ quantity: 2 })], rules, "2026-12-21")[0], applyPriceRules([line({ quantity: 12 })], rules, "2026-12-21")[0]];
    expect(few).toMatchObject({ unitPrice: 25, listPrice: 25, priceKind: "list" });
    expect(many).toMatchObject({ unitPrice: 22, listPrice: 25, priceKind: "wholesale", quantity: 12 });
  });

  it("reads today in São Paulo", () => {
    expect(todayInSaoPaulo(new Date("2026-12-22T02:30:00Z"))).toBe("2026-12-21");
  });
});
