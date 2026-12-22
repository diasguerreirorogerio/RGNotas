import { describe, expect, it } from "vitest";
import { addToCount, countCsv, countNote, countRows, findByCode, setCount } from "@/lib/stock-count";
import type { ProductFavorite } from "@/lib/types";

const product = (id: string, over: Partial<ProductFavorite> = {}): ProductFavorite => ({
  id, companyId: "c", description: `Produto ${id}`, code: `P${id}`, gtin: null, ncm: "00000000", cest: null, cfop: null,
  unit: "UN", unitPrice: 1, csosn: null, origin: null, stockQuantity: null, stockMin: null, createdAt: "", ...over,
});

describe("stock count", () => {
  const products = [
    product("1", { gtin: "07891234567895", stockQuantity: 10 }),
    product("2", { code: "ABC-9", stockQuantity: 3 }),
    product("3"),
  ];

  it("finds a product by GTIN (leading zeros ignored) or by internal code in any case", () => {
    expect(findByCode(products, "7891234567895")?.id).toBe("1");
    expect(findByCode(products, " abc-9 ")?.id).toBe("2");
    expect(findByCode(products, "999")).toBeNull();
    expect(findByCode(products, "")).toBeNull();
  });

  it("adds each scan and never goes below zero", () => {
    let count = addToCount({}, "1", 1);
    count = addToCount(count, "1", 1);
    expect(count["1"]).toBe(2);
    expect(addToCount(count, "1", -5)["1"]).toBe(0);
    expect(setCount(count, "1", 7.12345)["1"]).toBe(7.1235);
    expect(setCount(count, "1", null)).toEqual({});
  });

  it("lists only counted products with the difference, biggest first", () => {
    const rows = countRows(products, { "1": 8, "2": 3, "3": 5 });
    expect(rows.map((r) => [r.product.id, r.system, r.difference])).toEqual([
      ["3", null, 5],
      ["1", 10, -2],
      ["2", 3, 0],
    ]);
    expect(countNote("22/12/2026", rows[0])).toBe("Inventário 22/12/2026: sistema sem controle, contado 5");
  });

  it("exports a semicolon CSV with decimal commas", () => {
    const csv = countCsv(countRows([product("4", { description: 'Café "forte"; 500g', stockQuantity: 1.5 })], { "4": 2.25 }));
    expect(csv.startsWith("\uFEFFCódigo;GTIN;Descrição")).toBe(true);
    expect(csv).toContain('P4;;"Café ""forte""; 500g";UN;1,5;2,25;0,75');
  });
});
