// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { emptyPosTerminal, posCard, readPosTerminal, savePosTerminal } from "@/lib/pos-terminal";
import { toSaleInput } from "@/lib/pos";
import { emptyNfceForm, emptyNfcePayment, toNfceInput } from "@/lib/nfce-form";

const line = { productId: "p1", code: "A", gtin: null, description: "Café", ncm: "09012100", cest: null, cfop: "5102", unit: "UN", unitPrice: 10, quantity: 1, csosn: null };

describe("terminal of the counter and integrated payment", () => {
  beforeEach(() => localStorage.clear());

  it("nothing typed and nothing saved sends no card", () => {
    expect(posCard(emptyPosTerminal(), { auth: "", brand: "" })).toBeUndefined();
  });

  it("acquirer CNPJ and authorization make an integrated payment with the terminal of the counter", () => {
    const card = posCard({ acquirerCnpj: "11.222.333/0001-81", receiverCnpj: "11.222.333/0001-81", terminalId: " POS-01 " }, { auth: "123456", brand: "02" });
    expect(card).toEqual({ tpIntegra: 1, cnpj: "11222333000181", tBand: "02", cAut: "123456", cnpjReceb: "11222333000181", idTermPag: "POS-01" });
  });

  it("without the authorization it is not integrated", () => {
    expect(posCard({ ...emptyPosTerminal(), acquirerCnpj: "11222333000181" }, { auth: "", brand: "" })).toEqual({ tpIntegra: 2, cnpj: "11222333000181" });
  });

  it("keeps the terminal in this browser only", () => {
    savePosTerminal({ acquirerCnpj: "", receiverCnpj: "", terminalId: "CAIXA 1" });
    expect(readPosTerminal().terminalId).toBe("CAIXA 1");
    savePosTerminal(emptyPosTerminal());
    expect(localStorage.getItem("rgnotas.pos.terminal")).toBeNull();
  });

  it("the sale carries the card on a card payment and never on cash", () => {
    const card = { tpIntegra: 1 as const, cnpj: "11222333000181", cAut: "9" };
    expect(toSaleInput({ companyId: "c1", cart: [line], means: "03", received: 0, taxId: "", email: "", card }).payments[0]).toEqual({ tPag: "03", amount: 10, card });
    expect(toSaleInput({ companyId: "c1", cart: [line], means: "01", received: 0, taxId: "", email: "", card }).payments[0]).toEqual({ tPag: "01", amount: 10 });
  });

  it("the NFC-e form sends the receiver CNPJ and the terminal", () => {
    const form = { ...emptyNfceForm("c1"), payments: [{ ...emptyNfcePayment(), tPag: "17", amount: "10,00", cardReceiver: "11.222.333/0001-81", cardTerminal: "PIX-2" }] };
    expect(toNfceInput(form).payments[0]).toEqual({ tPag: "17", amount: 10, card: { tpIntegra: 2, cnpjReceb: "11222333000181", idTermPag: "PIX-2" } });
  });
});
