import { describe, expect, it } from "vitest";
import { formatQuantity, isLowStock, parseQuantity, quantityInput } from "@/lib/stock";

describe("stock helpers", () => {
  it("is low only for a tracked product at or below its minimum", () => {
    expect(isLowStock({ stockQuantity: 3, stockMin: 3 })).toBe(true);
    expect(isLowStock({ stockQuantity: -1, stockMin: 0 })).toBe(true);
    expect(isLowStock({ stockQuantity: 4, stockMin: 3 })).toBe(false);
    expect(isLowStock({ stockQuantity: null, stockMin: 3 })).toBe(false);
    expect(isLowStock({ stockQuantity: 1, stockMin: null })).toBe(false);
  });

  it("reads quantities typed the Brazilian or the plain way", () => {
    expect(parseQuantity("")).toBeNull();
    expect(parseQuantity("12")).toBe(12);
    expect(parseQuantity("12,5")).toBe(12.5);
    expect(parseQuantity("1.234,5")).toBe(1234.5);
    expect(parseQuantity("0.1234")).toBe(0.1234);
    expect(parseQuantity("0,12345")).toBeNaN();
    expect(parseQuantity("-1")).toBeNaN();
    expect(parseQuantity("abc")).toBeNaN();
  });

  it("shows quantities without trailing zeros", () => {
    expect(formatQuantity(1234.5, "pt")).toBe("1.234,5");
    expect(formatQuantity(-3, "en")).toBe("-3");
    expect(quantityInput(12.5, "pt")).toBe("12,5");
    expect(quantityInput(null, "pt")).toBe("");
  });
});
