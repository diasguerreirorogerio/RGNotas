import { describe, expect, it } from "vitest";
import { amountText, cashDifference } from "@/lib/cash-sessions";

describe("cash sessions helpers", () => {
  it("sends amounts with two decimals", () => {
    expect(amountText(50)).toBe("50.00");
    expect(amountText(1234.5)).toBe("1234.50");
  });

  it("gives counted minus expected, rounded to cents", () => {
    expect(cashDifference("170.00", null)).toBeNull();
    expect(cashDifference("170.00", 160)).toBe(-10);
    expect(cashDifference("0.30", 0.1 + 0.2)).toBe(0);
  });
});
