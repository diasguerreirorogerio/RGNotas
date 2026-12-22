import { describe, expect, it } from "vitest";
import { returnFromPurchase, toCreateInput } from "@/lib/nfe-form";
import type { PurchaseReturnDraft } from "@/lib/types";

const KEY = "52261211222333000181550010000004561000004567";
const draft: PurchaseReturnDraft = {
  accessKey: KEY,
  number: "456",
  supplier: { taxId: "11222333000181", name: "Atacado Bom Ltda", indIeDest: "1", stateRegistration: "101234567", street: "Rua 1", number: "10", complement: "", district: "Centro", zip: "74000000", cityCode: "5208707", city: "Goiania", state: "GO" },
  items: [
    { code: "P1", description: "Produto 1", ncm: "21069090", purchaseCfop: "5102", cfop: "5202", unit: "CX", quantity: "2.0000", unitPrice: "10.5000000000", discount: null, freight: "1.50", insurance: null, other: null },
    { code: "P2", description: "Produto 2", ncm: "21069090", purchaseCfop: "5910", cfop: "", unit: "UN", quantity: "1.0000", unitPrice: "3.0000000000", discount: null, freight: null, insurance: null, other: null },
  ],
  warnings: ["cfop_unknown"],
};

describe("returnFromPurchase", () => {
  it("makes an outgoing devolução to the supplier that refers to the purchase note", () => {
    const form = returnFromPurchase(draft, "c1");
    expect(form).toMatchObject({ companyId: "c1", natOp: "Devolução de compra", finNfe: "4", tpNf: "1", references: KEY, sendEmail: false });
    expect(form.recipient).toMatchObject({ taxId: "11222333000181", name: "Atacado Bom Ltda", indIeDest: "1", stateRegistration: "101234567", state: "GO", email: "" });
    expect(form.items[0]).toMatchObject({ code: "P1", cfop: "5202", quantity: "2", unitPrice: "10,50", freight: "1,50", csosn: "", cfopManual: true });
    expect(form.items[1].cfop).toBe("");
    expect(form.payments).toEqual([{ tPag: "90", amount: "0,00" }]);
    expect(form.additionalInfo).toBe(`Devolução da NF-e 456 de chave ${KEY}`);
  });

  it("turns into the API input with the reference and the supplier's address", () => {
    const input = toCreateInput(returnFromPurchase(draft, "c1"));
    expect(input).toMatchObject({ finNfe: 4, references: [KEY] });
    // Saída (tpNF 1) is the default and is left out of the input.
    expect(input.tpNf).toBeUndefined();
    expect(input.recipient).toMatchObject({ taxId: "11222333000181", indIeDest: 1, stateRegistration: "101234567", address: { cityCode: "5208707", state: "GO" } });
    expect(input.items[0]).toMatchObject({ cfop: "5202", quantity: 2, unitPrice: 10.5 });
  });
});
