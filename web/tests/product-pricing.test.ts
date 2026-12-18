import { describe, expect, it } from "vitest";
import { marginPercent, priceForMargin } from "@/lib/pricing";

describe("marginPercent", () => {
  it("is the share of the price that is not cost", () => {
    expect(marginPercent({ costPrice: 30, unitPrice: 50 })).toBe(40);
    expect(marginPercent({ costPrice: 7.3333, unitPrice: 10 })).toBe(26.7);
  });

  it("is negative below cost and null without a cost or a price", () => {
    expect(marginPercent({ costPrice: 60, unitPrice: 50 })).toBe(-20);
    expect(marginPercent({ costPrice: null, unitPrice: 50 })).toBeNull();
    expect(marginPercent({ costPrice: undefined, unitPrice: 50 })).toBeNull();
    expect(marginPercent({ costPrice: 10, unitPrice: 0 })).toBeNull();
  });
});

describe("priceForMargin", () => {
  it("finds the price that leaves the margin over the cost", () => {
    expect(priceForMargin(30, 40)).toBe(50);
    expect(priceForMargin(10, 0)).toBe(10);
  });

  it("refuses a margin of 100% or more", () => {
    expect(priceForMargin(10, 100)).toBeNull();
    expect(priceForMargin(10, 120)).toBeNull();
  });
});
