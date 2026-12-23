import { describe, expect, it } from "vitest";
import { buildReorder, reorderCsv, reorderText } from "@/lib/reorder";
import type { ProductFavorite } from "@/lib/types";

const p = (patch: Partial<ProductFavorite>) => ({ id: "x", companyId: "c", description: "Item", code: "", gtin: null, ncm: "", cest: null, cfop: null, unit: "UN", unitPrice: 1, csosn: null, origin: null, stockQuantity: null, stockMin: null, costPrice: null, createdAt: "", ...patch }) as ProductFavorite;

describe("purchase order from low stock", () => {
  it("suggests what reaches the minimum or the days to cover, and skips the rest", () => {
    const lines = buildReorder(
      [
        p({ id: "a", description: "Arroz", stockQuantity: 2, stockMin: 5 }),
        p({ id: "b", description: "Feijão", stockQuantity: 10, stockMin: 3 }),
        p({ id: "c", description: "Sal", stockQuantity: 50, stockMin: 3 }),
        p({ id: "d", description: "Sem controle" }),
        p({ id: "e", description: "No mínimo", stockQuantity: 4, stockMin: 4 }),
      ],
      [{ productId: "a", quantity: "30" }, { productId: "b", quantity: "60" }, { productId: "c", quantity: "3" }],
      30,
      15,
    );
    expect(lines.map((l) => [l.description, l.suggested, l.dailySales])).toEqual([
      ["Arroz", 13, 1],
      ["No mínimo", 1, 0],
      ["Feijão", 20, 2],
    ]);
  });

  it("writes the order as text and as CSV", () => {
    const rows = [{ description: "Arroz", code: "A1", gtin: "789", unit: "UN", quantity: 3, costPrice: 4.5 }, { description: "Zero", code: "", gtin: null, unit: "UN", quantity: 0, costPrice: null }];
    expect(reorderText("Loja", rows, "Entregar sexta")).toBe("Pedido de compra — Loja\n\n• 3 UN — Arroz (cód. A1)\n\nEntregar sexta");
    expect(reorderCsv(rows).split("\r\n")[1]).toBe("A1;789;Arroz;UN;3;4,50;13,50");
  });
});
