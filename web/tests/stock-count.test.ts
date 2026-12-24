import { describe, expect, it } from "vitest";
import { addToCount, chooseSector, countCsv, countFile, countNote, countRows, findByCode, importCountFile, mergedCount, readCountDraft, removeSector, sectorBreakdown, setCount } from "@/lib/stock-count";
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

  it("keeps sectors apart, sums them and reads the old single count as Geral", () => {
    expect(readCountDraft({ "1": 2 })).toEqual({ sector: "Geral", sectors: { Geral: { "1": 2 } } });
    expect(readCountDraft("junk")).toEqual({ sector: "Geral", sectors: { Geral: {} } });
    let draft = readCountDraft({ "1": 2 });
    draft = chooseSector(draft, "Depósito");
    draft = { ...draft, sectors: { ...draft.sectors, Depósito: addToCount(draft.sectors["Depósito"], "1", 5) } };
    expect(draft.sector).toBe("Depósito");
    expect(mergedCount(draft)).toEqual({ "1": 7 });
    expect(sectorBreakdown(draft, "1")).toEqual([{ sector: "Geral", quantity: 2 }, { sector: "Depósito", quantity: 5 }]);
    expect(removeSector(draft, "Depósito")).toEqual({ sector: "Geral", sectors: { Geral: { "1": 2 } } });
    expect(readCountDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
  });

  it("imports another person's file as its own sector, matching by GTIN or code", () => {
    const file = countFile("c", "Depósito", " Ana ", { "1": 4, "2": 1 }, products, new Date("2026-12-24T10:00:00Z"));
    expect(file).toMatchObject({ sector: "Depósito", person: "Ana", items: [{ productId: "1", code: "P1", gtin: "07891234567895", quantity: 4 }, { productId: "2", code: "ABC-9", gtin: null, quantity: 1 }] });
    // On another device the ids differ: GTIN and code still find the products.
    const remote = { ...file, items: [...file.items.map((i) => ({ ...i, productId: `x${i.productId}` })), { productId: "zz", code: "NOPE", gtin: null, quantity: 1 }] };
    const draft = readCountDraft({});
    const result = importCountFile(draft, remote, "c", products);
    expect(result).toMatchObject({ sector: "Depósito — Ana", added: 2, skipped: 1 });
    if ("draft" in result) {
      expect(result.draft.sectors["Depósito — Ana"]).toEqual({ "1": 4, "2": 1 });
      expect(result.draft.sector).toBe("Geral");
      const again = importCountFile(result.draft, remote, "c", products);
      expect("sector" in again && again.sector).toBe("Depósito — Ana (2)");
    }
    expect(importCountFile(draft, remote, "other", products)).toEqual({ error: "other_company" });
    expect(importCountFile(draft, { kind: "x" }, "c", products)).toEqual({ error: "invalid" });
  });
});
