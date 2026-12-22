import { describe, expect, it } from "vitest";
import { itemTax, type NfeItemForm } from "@/lib/nfe-form";
import { toProductInput } from "@/lib/nfe-products";

const item = (over: Partial<NfeItemForm>): NfeItemForm => ({ code: "", description: "Refrigerante 2L", ncm: "22021000", cfop: "5401", unit: "UN", quantity: "1", unitPrice: "10,00", csosn: "", ...over });

describe("ICMS-ST on the NF-e item", () => {
  it("CSOSN 202 sends the MVA, the internal rate of the destination and the rate of the operation", () => {
    expect(itemTax(item({ csosn: "202", pMVAST: "40,5", pICMSST: "19", pICMS: "12" }))).toEqual({ csosn: "202", pMVAST: 40.5, pICMSST: 19, pICMS: 12 });
  });

  it("CSOSN 201 also sends the credit rate when typed", () => {
    expect(itemTax(item({ csosn: "201", pCredSN: "2,5", pMVAST: "40", pICMSST: "19", pICMS: "12" }))).toEqual({ csosn: "201", pCredSN: 2.5, pMVAST: 40, pICMSST: 19, pICMS: 12 });
  });

  it("other CSOSN never send the ST rates", () => {
    expect(itemTax(item({ csosn: "102", pMVAST: "40" }))).toEqual({ csosn: "102" });
  });

  it("a product saved from a 201/202 item keeps the company CSOSN", () => {
    expect(toProductInput(item({ csosn: "202" }))?.csosn).toBeNull();
  });
});
