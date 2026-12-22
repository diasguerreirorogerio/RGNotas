import { describe, expect, it } from "vitest";
import { CODE128_WIDTHS, barRuns, code128Modules, ean13Modules, ean8Modules, labelBarcode } from "@/lib/barcode-svg";

describe("Code 128 table", () => {
  it("has 11 modules in every value and 13 in the stop", () => {
    expect(CODE128_WIDTHS).toHaveLength(107);
    CODE128_WIDTHS.forEach((widths, value) => {
      const sum = widths.split("").reduce((total, w) => total + Number(w), 0);
      expect([value, sum]).toEqual([value, value === 106 ? 13 : 11]);
    });
    expect(new Set(CODE128_WIDTHS).size).toBe(107);
  });

  it("starts with set B, checks and stops", () => {
    const modules = code128Modules("PJJ123C");
    expect(modules.startsWith("11010010000")).toBe(true);
    expect(modules.endsWith("1100011101011")).toBe(true);
    expect(modules).toHaveLength(11 * (7 + 2) + 13);
    // Check value: (104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7) mod 103 = 55.
    expect(modules.slice(11 * 8, 11 * 9)).toBe(code128Modules("W").slice(11, 22));
  });
});

describe("EAN", () => {
  it("draws an EAN-13 with its guards and the parity of the first digit", () => {
    const modules = ean13Modules("5901234123457");
    expect(modules).toHaveLength(95);
    expect(modules.slice(0, 3)).toBe("101");
    expect(modules.slice(45, 50)).toBe("01010");
    expect(modules.slice(92)).toBe("101");
    // First digit 5 → LGGLLG: the 9 (second digit) in L, the 0 (third) in G.
    expect(modules.slice(3, 10)).toBe("0001011");
    expect(modules.slice(10, 17)).toBe("0100111");
    // The last digit 7 in R.
    expect(modules.slice(85, 92)).toBe("1000100");
  });

  it("draws an EAN-8", () => {
    const modules = ean8Modules("96385074");
    expect(modules).toHaveLength(67);
    expect(modules.slice(31, 36)).toBe("01010");
  });
});

describe("labelBarcode", () => {
  it("uses the GTIN when its check digit is right, and the internal code otherwise", () => {
    expect(labelBarcode("7891234567895", "CAM-1")?.kind).toBe("ean13");
    expect(labelBarcode("012345678905", "X")).toMatchObject({ kind: "ean13", text: "0012345678905" });
    expect(labelBarcode("96385074", "X")?.kind).toBe("ean8");
    expect(labelBarcode("7891234567890", "CAM-1")).toMatchObject({ kind: "code128", text: "CAM-1" });
    expect(labelBarcode(null, "")).toBeNull();
    expect(labelBarcode(null, "café")).toBeNull();
  });

  it("turns the modules into bar runs", () => {
    expect(barRuns("1011001")).toEqual([[0, 1], [2, 2], [6, 1]]);
  });
});
