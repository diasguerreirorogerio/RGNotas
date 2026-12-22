import { describe, expect, it } from "vitest";
import { itemBatches, type NfeItemForm } from "@/lib/nfe-form";

const item = (over: Partial<NfeItemForm>): NfeItemForm => ({ code: "", description: "Dipirona 500mg", ncm: "30049099", cfop: "5102", unit: "CX", quantity: "3", unitPrice: "9,90", csosn: "", ...over });

describe("lot and expiry of the item", () => {
  it("sends one lot with the whole quantity when the lot number is typed", () => {
    expect(itemBatches(item({ lotNumber: " L118 ", lotManufacturedOn: "2026-11-02", lotExpiresOn: "2027-05-02" }))).toEqual({ batches: [{ number: "L118", quantity: 3, manufacturedOn: "2026-11-02", expiresOn: "2027-05-02" }] });
  });

  it("sends nothing without a lot number", () => {
    expect(itemBatches(item({ lotExpiresOn: "2027-05-02" }))).toEqual({});
  });
});
