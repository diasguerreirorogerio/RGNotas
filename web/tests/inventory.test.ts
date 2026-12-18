import { describe, expect, it } from "vitest";
import { brDate, defaultInventoryDate, inventoryFileName, inventoryXlsx } from "@/lib/inventory";
import type { Inventory } from "@/lib/types";

const inventory: Inventory = {
  date: "2026-12-31", asOf: "2027-01-01T03:00:00.000Z", totalValue: 64.05, withoutCost: 1, negative: 0,
  lines: [
    { productId: "p1", description: "Camiseta", code: "CAM", ncm: "61091000", unit: "UN", quantity: 3, unitCost: 21.35, total: 64.05 },
    { productId: "p2", description: "Boné", code: "", ncm: "65050090", unit: "UN", quantity: 2, unitCost: null, total: null },
  ],
};

describe("inventory", () => {
  it("writes the lines and the total in a spreadsheet", async () => {
    const xml = new TextDecoder().decode(new Uint8Array(await inventoryXlsx(inventory, "Acme").arrayBuffer()));
    expect(xml).toContain("Inventário de Acme em 31/12/2026");
    expect(xml).toContain(">Camiseta<");
    expect(xml).toContain("<v>64.05</v>");
    expect(xml).toContain(">61091000<");
  });

  it("names the file and picks the default day", () => {
    expect(inventoryFileName("Loja São José", "2026-12-31")).toBe("inventario-loja-sao-jose-2026-12-31.xlsx");
    expect(brDate("2026-12-31")).toBe("31/12/2026");
    expect(defaultInventoryDate(new Date("2026-12-18T12:00:00Z"))).toBe("2026-12-31");
    expect(defaultInventoryDate(new Date("2027-03-01T12:00:00Z"))).toBe("2026-12-31");
  });
});
