// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NfeForm } from "@/components/nfe/nfe-form";
import { complementFromDocument, emptyForm, referenceKeys, returnCfop, returnFromDocument, toCreateInput } from "@/lib/nfe-form";
import { nfeActions, type NfeDocument } from "@/lib/nfe";
import type { Company } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ create: vi.fn(), validate: vi.fn(), resubmit: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ fiscalEnvironment: "test", features: { nfeProduction: false } }) }));
vi.mock("@/lib/nfe", async (original) => ({ ...(await original<typeof import("@/lib/nfe")>()), createNfe: mocks.create, validateNfe: mocks.validate, resubmitNfe: mocks.resubmit, getNfeSettings: vi.fn().mockRejectedValue(new Error("off")) }));

const KEY = "35261111222333000181550010000000071876543211";
const sale = (patch: Partial<NfeDocument> = {}) => ({
  type: "nfe", id: "n1", companyId: "c1", status: "authorized", documentsReady: true, natOp: "Venda", additionalInfo: "Obrigado", accessKey: KEY, number: 7,
  finNfe: 1, tpNf: 1, references: [],
  recipient: { taxId: "12345678909", name: "Maria", indIeDest: 9, stateRegistration: null, email: null, address: { street: "Rua", number: "1", complement: null, district: "Centro", zip: "01001000", cityCode: "3550308", city: "SP", state: "SP" } },
  items: [
    { nItem: 1, code: "A", description: "Camiseta", ncm: "61091000", cfop: "5102", unit: "UN", quantity: "2.0000", unitPrice: "10.0000000000", total: "20.00", tax: { csosn: "102" } },
    { nItem: 2, code: "B", description: "Calça", ncm: "62034200", cfop: "6405", unit: "UN", quantity: "1.0000", unitPrice: "30.0000000000", total: "30.00", tax: { csosn: "500" } },
  ],
  payment: { payments: [{ tPag: "17", amount: "50.00" }], change: "0.00" },
  ...patch,
}) as unknown as NfeDocument;

describe("devolução and complementar in the form library", () => {
  it("maps a sale CFOP to the CFOP that returns it, in the other direction", () => {
    expect(returnCfop("5102")).toBe("1202");
    expect(returnCfop("6102")).toBe("2202");
    expect(returnCfop("5101")).toBe("1201");
    expect(returnCfop("5405")).toBe("1411");
    expect(returnCfop("6403")).toBe("2411");
    expect(returnCfop("5949")).toBe("");
    expect(returnCfop("1202")).toBe("");
  });

  it("reads the keys one per line or separated by commas, without the spaces of the DANFE", () => {
    expect(referenceKeys(`3526 1111 2223\n\n , ${KEY.toLowerCase()}`)).toEqual(["352611112223", KEY]);
  });

  it("a devolução of a sale is an entrada that refers to the sale, with return CFOPs and no payment", () => {
    const form = returnFromDocument(sale());
    expect(form).toMatchObject({ finNfe: "4", tpNf: "0", references: KEY, natOp: "Devolução de venda", change: "" });
    expect(form.items.map((item) => item.cfop)).toEqual(["1202", "2411"]);
    expect(form.items.every((item) => item.cfopManual)).toBe(true);
    expect(form.payments).toEqual([{ tPag: "90", amount: "0,00" }]);
    const input = toCreateInput(form);
    expect(input).toMatchObject({ finNfe: 4, tpNf: 0, references: [KEY], payments: [{ tPag: "90", amount: 0 }] });
  });

  it("a complementar refers to the note, keeps its CFOPs and is a saída", () => {
    const input = toCreateInput(complementFromDocument(sale()));
    expect(input).toMatchObject({ finNfe: 2, references: [KEY] });
    expect(input.tpNf).toBeUndefined();
    expect(input.items.map((item) => item.cfop)).toEqual(["5102", "6405"]);
  });

  it("a normal note sends none of finNfe, tpNf and references", () => {
    const input = toCreateInput({ ...emptyForm("c1"), references: KEY, tpNf: "0" });
    expect(input).not.toHaveProperty("finNfe");
    expect(input).not.toHaveProperty("tpNf");
    expect(input).not.toHaveProperty("references");
  });

  it("a devolução of a NFC-e asks for the consumer, refers to the NFC-e and sends no e-mail without one", () => {
    const form = returnFromDocument(sale({ type: "nfce", recipient: null, finNfe: undefined, tpNf: undefined, items: [sale().items[0]] }));
    expect(form).toMatchObject({ finNfe: "4", tpNf: "0", references: KEY, sendEmail: false, additionalInfo: `Devolução da NFC-e de chave ${KEY}` });
    expect(form.recipient).toMatchObject({ taxId: "", name: "", indIeDest: "9", street: "" });
    expect(form.items.map((item) => item.cfop)).toEqual(["1202"]);
    const identified = returnFromDocument(sale({ type: "nfce", finNfe: undefined, tpNf: undefined }));
    expect(identified.recipient).toMatchObject({ taxId: "12345678909", name: "Maria", indIeDest: "9", street: "Rua" });
  });

  it("offers Return on an authorized normal NF-e or NFC-e, and Complement only on the NF-e", () => {
    const can = () => true;
    expect(nfeActions(sale(), can)).toMatchObject({ returnGoods: true, complement: true });
    expect(nfeActions(sale({ status: "rejected" }), can)).toMatchObject({ returnGoods: false, complement: false });
    expect(nfeActions(sale({ type: "nfce", finNfe: undefined }), can)).toMatchObject({ returnGoods: true, complement: false });
    expect(nfeActions(sale({ type: "nfce", status: "cancelled" }), can)).toMatchObject({ returnGoods: false, complement: false });
    expect(nfeActions(sale({ finNfe: 4 }), can)).toMatchObject({ returnGoods: false, complement: false });
    expect(nfeActions(sale(), () => false)).toMatchObject({ returnGoods: false, complement: false });
  });
});

const companies = [{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme", address: { state: "SP" } }] as Company[];
const renderForm = (initial = emptyForm("c1")) => render(<NextIntlClientProvider locale="en" messages={messages}><NfeForm companies={companies} initial={initial} /></NextIntlClientProvider>);
const form = messages.Nfe.form;
/** A label that starts with (or contains) the text, whatever marks the field adds after it. */
const startsWith = (text: string) => (content: string) => content.startsWith(text);
const includes = (text: string) => (content: string) => content.includes(text);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.validate.mockResolvedValue({ valid: true, accessKeyPreview: "3526" + "1".repeat(40) });
});
afterEach(cleanup);

describe("NF-e form purpose", () => {
  it("a normal note hides the key field and the no-payment means", () => {
    renderForm();
    expect(screen.queryByLabelText(includes(form.references))).toBeNull();
    expect(screen.queryByRole("option", { name: form.paymentMeans["90"] })).toBeNull();
  });

  it("choosing devolução asks for the key and the direction and sets the payment to 'no payment'", () => {
    renderForm();
    fireEvent.change(screen.getByLabelText(startsWith(form.finNfe)), { target: { value: "4" } });
    expect(screen.getByLabelText(includes(form.references))).toBeTruthy();
    expect(screen.getByLabelText(startsWith(form.tpNf))).toBeTruthy();
    expect((screen.getByLabelText(startsWith(form.payments.means)) as HTMLSelectElement).value).toBe("90");
    expect(screen.getByText(form.payments.noPayment)).toBeTruthy();
    // Back to normal: an ordinary payment again, and no direction.
    fireEvent.change(screen.getByLabelText(startsWith(form.finNfe)), { target: { value: "1" } });
    expect(screen.queryByLabelText(startsWith(form.tpNf))).toBeNull();
    expect((screen.getByLabelText(startsWith(form.payments.means)) as HTMLSelectElement).value).toBe("17");
  });

  it("a devolução opened from a sale validates with the key, the return CFOPs and no payment", async () => {
    renderForm(returnFromDocument(sale()));
    fireEvent.click(screen.getByRole("button", { name: "Validate" }));
    await waitFor(() => expect(mocks.validate).toHaveBeenCalledTimes(1));
    expect(mocks.validate.mock.calls[0][0]).toMatchObject({ finNfe: 4, tpNf: 0, references: [KEY], payments: [{ tPag: "90", amount: 0 }], items: [{ cfop: "1202" }, { cfop: "2411" }] });
  });
});
