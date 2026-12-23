import { describe, expect, it } from "vitest";
import { daysWithoutSale, defaultSalesPeriod, productSalesFileName, productSalesXlsx, sortSales, type ProductSalesLine, type ProductSalesReport } from "@/lib/product-sales";

const line = (patch: Partial<ProductSalesLine>): ProductSalesLine => ({
  productId: null, code: "", description: "Item", unit: "UN", quantity: "1", returned: "0", amount: "1.00", notes: 1, lastSoldAt: null, stockQuantity: null, ...patch,
});

describe("product sales helpers", () => {
  it("keeps the revenue order or sorts by quantity, ties by name", () => {
    const lines = [line({ description: "Calça", quantity: "1", amount: "90.00" }), line({ description: "Meia", quantity: "6", amount: "30.00" }), line({ description: "Boné", quantity: "6", amount: "20.00" })];
    expect(sortSales(lines, "amount")).toBe(lines);
    expect(sortSales(lines, "quantity").map((l) => l.description)).toEqual(["Boné", "Meia", "Calça"]);
  });

  it("sorts by lowest margin, below cost first and without cost last", () => {
    const lines = [line({ description: "Sem custo", margin: null }), line({ description: "Boa", margin: 40 }), line({ description: "Prejuízo", margin: -12.5 })];
    expect(sortSales(lines, "margin").map((l) => l.description)).toEqual(["Prejuízo", "Boa", "Sem custo"]);
  });

  it("picks the last 30 days in São Paulo, also late at night", () => {
    expect(defaultSalesPeriod(new Date("2026-12-18T02:00:00Z"))).toEqual({ from: "2026-11-18", to: "2026-12-17" });
    expect(defaultSalesPeriod(new Date("2026-03-01T12:00:00Z"))).toEqual({ from: "2026-01-31", to: "2026-03-01" });
  });

  it("counts the days without a sale up to the end of the period", () => {
    expect(daysWithoutSale("2026-12-05T15:00:00.000Z", "2026-12-15")).toBe(10);
    expect(daysWithoutSale("2026-12-15T15:00:00.000Z", "2026-12-15")).toBe(0);
    expect(daysWithoutSale(null, "2026-12-15")).toBeNull();
  });

  it("names the spreadsheet without accents and builds both sheets", async () => {
    expect(productSalesFileName("Padaria São João", "2026-12-01", "2026-12-31")).toBe("vendas-por-produto-padaria-sao-joao-2026-12-01-a-2026-12-31.xlsx");
    const report: ProductSalesReport = {
      from: "2026-12-01", to: "2026-12-31", generatedAt: "2026-12-31T12:00:00Z", truncated: false,
      products: [line({ description: "Camiseta", quantity: "2", amount: "40.00" })],
      idle: [{ productId: "p", code: "B", description: "Boné", unit: "UN", stockQuantity: "12.0000", lastSoldAt: null }],
      totals: { quantityLines: 1, amount: "40.00", returnedAmount: "0.00" },
    };
    const blob = productSalesXlsx(report, "Acme");
    expect(blob.type).toContain("spreadsheetml");
    expect(blob.size).toBeGreaterThan(500);
  });
});
