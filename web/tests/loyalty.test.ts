import { describe, expect, it } from "vitest";
import { cashbackFor, parseCashbackPercent, spreadDiscount, usableCashback } from "@/lib/loyalty";

describe("loyalty", () => {
  it("reads the rate up to 50%", () => {
    expect(parseCashbackPercent("2,5%")).toBe(2.5);
    expect(parseCashbackPercent("50")).toBe(50);
    expect(parseCashbackPercent("51")).toBeNull();
    expect(parseCashbackPercent("abc")).toBeNull();
  });

  it("works out the cashback like the API", () => {
    expect(cashbackFor(10000, "2.00")).toBe(200);
    expect(cashbackFor(1999, "2.50")).toBe(50);
    expect(cashbackFor(1, 1)).toBe(0);
  });

  it("keeps one cent on the note", () => {
    expect(usableCashback(500, 300)).toBe(299);
    expect(usableCashback(200, 300)).toBe(200);
    expect(usableCashback(0, 300)).toBe(0);
  });

  it("spreads the discount in exact cents, never above a line", () => {
    const cart = [{ quantity: 1, unitPrice: 10 }, { quantity: 3, unitPrice: 0.33 }, { quantity: 1, unitPrice: 0.01 }];
    const shares = spreadDiscount(cart, 500);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(500);
    expect(shares[2]).toBeLessThanOrEqual(1);
    expect(spreadDiscount(cart, 0)).toEqual([0, 0, 0]);
    expect(spreadDiscount([{ quantity: 1, unitPrice: 1 }], 500)).toEqual([100]);
  });
});
