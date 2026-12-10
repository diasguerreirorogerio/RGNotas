import { describe, expect, it } from "vitest";
import { CUSTOMER_SHEET_HEADER, customerListXlsx, customerTemplateXlsx } from "@/lib/customer-sheet";
import type { SavedCustomer } from "@/lib/types";

/** The workbook is stored without compression, so its XML reads as text. */
async function sheetXml(blob: Blob): Promise<string> {
  return new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
}

describe("customer spreadsheets", () => {
  it("the template has the columns the API reads and example rows", async () => {
    const xml = await sheetXml(customerTemplateXlsx());
    for (const column of CUSTOMER_SHEET_HEADER) expect(xml).toContain(`>${column}<`);
    expect(xml).toContain("3550308");
  });

  it("exports the customers in the same columns, keeping documents and CEP as text", async () => {
    const customer: SavedCustomer = {
      taxId: "01222333000128", name: "Zero Ltda", email: "a@b.test", indIeDest: 1, stateRegistration: "123",
      address: { street: "Rua A", number: "1", complement: null, district: "Centro", zip: "01001000", cityCode: "3550308", city: "São Paulo", state: "SP" },
      lastUsedAt: "", createdAt: "", updatedAt: "",
    };
    const xml = await sheetXml(customerListXlsx([customer, { ...customer, taxId: "52998224725", address: null, indIeDest: null }]));
    expect(xml).toContain(">01222333000128<");
    expect(xml).toContain(">01001000<");
    expect(xml).toContain(">Zero Ltda<");
    expect(xml).not.toContain("<v>1222333000128</v>");
  });
});
