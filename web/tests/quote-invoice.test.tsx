// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NewInvoicePage from "@/app/(dashboard)/app/invoices/new/page";
import { quoteInput } from "@/components/quotes/quote-form";
import type { Quote } from "@/lib/api";
import { quoteInvoiceHref, quoteToFormValues } from "@/lib/invoice-copy";
import type { Company } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), get: vi.fn(), link: vi.fn(), push: vi.fn(), findCustomer: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => false, fiscalEnvironment: "test" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, back: vi.fn() }) }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  companies: { list: mocks.list },
  invoices: { create: mocks.create },
  quotes: { get: mocks.get, linkInvoice: mocks.link },
  customers: { find: mocks.findCustomer },
}));

const company: Company = {
  id: "company-1", tenantId: "tenant-1", legalName: "Example LTDA", taxId: "11222333000181", taxRegime: "Simples Nacional", simpleNational: true, simplesRate: "6.54",
  environment: "test", status: "ready", address: {}, municipalityCode: "3550308", defaultServiceCode: "010101", setupGaps: [],
  createdAt: "2026-10-09T12:00:00Z", updatedAt: "2026-10-09T12:00:00Z",
};
const quote: Quote = {
  id: "quote/1", companyId: "company-1", number: 7,
  customer: { name: "Maria Souza", taxId: "52998224725", email: "maria@example.com", city: "Campinas", state: "SP" },
  service: { description: "Website redesign", code: "010101", municipalityCode: "3509502" },
  amount: 1500, amountCents: 150000, notes: "50% upfront", validUntil: "2026-12-31", expired: false,
  status: "accepted", invoiceId: null, invoicedAt: null, createdAt: "2026-12-01T12:00:00Z", updatedAt: "2026-12-02T12:00:00Z",
};
const t = messages.Quotes;
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><NewInvoicePage /></NextIntlClientProvider>);
const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.list.mockResolvedValue({ items: [company], hasMore: false, nextCursor: null });
  mocks.create.mockResolvedValue({ id: "invoice-1" });
  mocks.get.mockResolvedValue(quote);
  mocks.link.mockResolvedValue({ ...quote, status: "invoiced", invoiceId: "invoice-1" });
  mocks.findCustomer.mockResolvedValue(null);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  window.history.replaceState({}, "", "/app/invoices/new?quote=quote%2F1");
});
afterEach(() => { cleanup(); window.history.replaceState({}, "", "/"); });

describe("quote to invoice values", () => {
  it("links to the new invoice with the encoded quote id", () => {
    expect(quoteInvoiceHref("quote/1")).toBe("/app/invoices/new?quote=quote%2F1");
  });
  it("fills customer, service and amount, with today as competence and without the proposal notes", () => {
    expect(quoteToFormValues(quote, "2026-12-17")).toMatchObject({
      companyId: "company-1", externalId: "", customerTaxId: "529.982.247-25", customerName: "Maria Souza", customerEmail: "maria@example.com",
      city: "Campinas", state: "SP", serviceDescription: "Website redesign", serviceCode: "010101", municipalityCode: "3509502",
      competenceDate: "2026-12-17", amount: "1.500,00", deduction: "", notes: "", abroad: "", sendEmail: true,
    });
  });
  it("leaves blank what the quote does not have, and sends no email without an address", () => {
    const bare = { ...quote, customer: { name: "Ana", taxId: null, email: null, city: null, state: null }, service: { ...quote.service, municipalityCode: null } };
    expect(quoteToFormValues(bare, "2026-12-17")).toMatchObject({ customerTaxId: "", customerEmail: "", city: "", state: "", municipalityCode: "", sendEmail: false });
  });
});

describe("quote form input", () => {
  const tr = (key: string) => key;
  const values = { companyId: "company-1", customerName: " Maria ", customerTaxId: "529.982.247-25", customerEmail: "", city: "", state: "SP", description: " Site ", serviceCode: "010101", municipalityCode: "", amount: "1.500,00", validUntil: "", notes: "" };
  it("builds the request with cents and leaves blank optional fields out", () => {
    expect(quoteInput(values, tr)).toEqual({ input: {
      companyId: "company-1", customer: { name: "Maria", taxId: "52998224725", email: undefined, city: undefined, state: "SP" },
      service: { description: "Site", code: "010101", municipalityCode: undefined }, amountCents: 150000, notes: undefined, validUntil: undefined,
    } });
  });
  it("points at the fields to fix", () => {
    expect(quoteInput({ ...values, amount: "", customerTaxId: "111.111.111-11", serviceCode: "123", municipalityCode: "12" }, tr)).toEqual({ errors: {
      amount: "form.invalidAmount", customerTaxId: "form.invalidTaxId", serviceCode: "form.invalidCode", municipalityCode: "form.invalidMunicipality",
    } });
  });
});

describe("New invoice from a quote", () => {
  it("prefills the form and links the issued invoice to the quote", async () => {
    renderPage();
    await screen.findByText(messages.Invoices.quoteBanner.replace("{number}", "7").replace("{name}", "Maria Souza"));
    expect(mocks.get).toHaveBeenCalledWith("quote/1");
    expect(field(/Service description/i).value).toBe("Website redesign");
    expect(field(/Total amount/i).value).toBe("1.500,00");
    expect(field(/CPF or CNPJ/i).value).toBe("529.982.247-25");
    fireEvent.click(screen.getByRole("button", { name: messages.Invoices.submit }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(mocks.create.mock.calls[0][0]).toMatchObject({ amount: 1500, service: { description: "Website redesign", code: "010101", municipalityCode: "3509502" } });
    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith("quote/1", "invoice-1"));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/app/invoices/invoice-1"));
  });

  it("still opens the issued invoice when linking it to the quote fails", async () => {
    mocks.link.mockRejectedValue(new Error("network"));
    renderPage();
    await screen.findByText(/Details from quote no\. 7/);
    fireEvent.click(screen.getByRole("button", { name: messages.Invoices.submit }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/app/invoices/invoice-1"));
  });

  it("does not prefill a quote that already became an invoice", async () => {
    mocks.get.mockResolvedValue({ ...quote, status: "invoiced", invoiceId: "invoice-0" });
    renderPage();
    await screen.findByText(messages.Invoices.quoteAlreadyInvoiced);
    expect(field(/Service description/i).value).toBe("");
  });

  it("says so when the quote cannot be loaded", async () => {
    mocks.get.mockRejectedValue(new Error("gone"));
    renderPage();
    await screen.findByText(messages.Invoices.quoteFailed);
    expect(t.title).toBe("Quotes");
  });
});
