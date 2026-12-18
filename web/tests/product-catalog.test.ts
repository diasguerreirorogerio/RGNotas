import { describe, expect, it } from "vitest";
import { PRODUCT_SHEET_HEADER, productCatalogXlsx, productTemplateXlsx } from "@/lib/product-catalog";
import type { ProductFavorite } from "@/lib/types";

/** The workbook is stored without compression, so its XML reads as text. */
async function sheetXml(blob: Blob): Promise<string> {
  return new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
}

describe("product catalog spreadsheets", () => {
  it("the template has the columns the API reads and an example row", async () => {
    const xml = await sheetXml(productTemplateXlsx());
    for (const column of PRODUCT_SHEET_HEADER) expect(xml).toContain(`>${column}<`);
    expect(xml).toContain("61091000");
  });

  it("exports the catalog in the same columns, keeping the zeros of the NCM", async () => {
    const product: ProductFavorite = { id: "p1", companyId: "c1", description: "Arroz", code: "ARZ", gtin: null, ncm: "01006300", cest: null, cfop: "5102", unit: "KG", unitPrice: 25.5, csosn: "102", origin: 0, costPrice: 18.4, createdAt: "2026-11-01T00:00:00Z" };
    const xml = await sheetXml(productCatalogXlsx([product]));
    expect(xml).toContain(">Arroz<");
    expect(xml).toContain(">01006300<");
    expect(xml).toContain("<v>25.5</v>");
    expect(xml).toContain("<v>18.4</v>");
  });
});
