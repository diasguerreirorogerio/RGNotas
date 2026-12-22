// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompanyForm } from "@/components/dashboard/company-form";
import { ApiError, type CertificateIdentity } from "@/lib/api";
import messages from "@/messages/en.json";

// Plain functions (not vi.fn): vitest would track a rejected promise and report it as unhandled.
const api = vi.hoisted(() => ({
  state: {
    lookup: (() => Promise.resolve(null)) as (taxId: string) => Promise<unknown>,
    inspect: (() => Promise.resolve(null)) as (body: FormData) => Promise<unknown>,
    inspected: [] as FormData[],
    uploaded: [] as { companyId: string; body: FormData }[],
    lookups: [] as string[],
  },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ fiscalEnvironment: "test", can: () => true }) }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  cnpj: { lookup: (taxId: string) => { api.state.lookups.push(taxId); return api.state.lookup(taxId); } },
  companies: { list: () => Promise.resolve({ items: [], hasMore: false, nextCursor: null }) },
  billing: { plan: () => Promise.resolve({ usage: { activeCompanies: 0, maxActiveCompanies: 999999 } }) },
  certificates: {
    inspect: (body: FormData) => { api.state.inspected.push(body); return api.state.inspect(body); },
    create: (companyId: string, body: FormData) => { api.state.uploaded.push({ companyId, body }); return Promise.resolve({ id: "cert-1" }); },
  },
}));
vi.mock("@/lib/viacep", () => ({ lookupCep: vi.fn() }));
vi.mock("@/lib/nfe", () => ({ updateNfeSettings: vi.fn() }));

const VALID = "11222333000181";
const PASSWORD = "s3nha";
const profile = {
  legalName: "EMPRESA EXEMPLO LTDA", tradeName: "EXEMPLO",
  address: { zip: "01310100", street: "RUA DAS FLORES", number: "123", complement: "", district: "CENTRO", city: "SAO PAULO", state: "SP" },
  municipalityCode: "3550308", simples: false, mei: true, active: true, situation: "ATIVA",
};
const identity: CertificateIdentity = { taxId: VALID, legalName: "EMPRESA EXEMPLO LTDA", validFrom: "2026-01-01T00:00:00.000Z", validUntil: "2027-06-30T12:00:00.000Z", expired: false };
const created = { id: "company-9", legalName: "EMPRESA EXEMPLO LTDA", taxId: VALID };
const onSave = vi.fn();
const renderForm = () => render(<NextIntlClientProvider locale="en" messages={messages}><CompanyForm onSave={onSave} onCancel={vi.fn()} /></NextIntlClientProvider>);
const input = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const continueButton = () => screen.getByRole("button", { name: /continue/i }) as HTMLButtonElement;
const pfx = () => new File([new Uint8Array([1, 2, 3])], "empresa.pfx", { type: "application/x-pkcs12" });

async function readCertificate(file = pfx()) {
  fireEvent.click(screen.getByRole("button", { name: "Fill from the A1 certificate" }));
  fireEvent.change(screen.getByLabelText(/PKCS#12/), { target: { files: [file] } });
  fireEvent.change(input(/Certificate password/i), { target: { value: PASSWORD } });
  fireEvent.click(screen.getByRole("button", { name: "Read certificate" }));
  return file;
}

beforeEach(() => {
  api.state.lookup = () => Promise.resolve(profile);
  api.state.inspect = () => Promise.resolve(identity);
  api.state.inspected.length = 0; api.state.uploaded.length = 0; api.state.lookups.length = 0;
  onSave.mockReset(); onSave.mockResolvedValue(created);
});
afterEach(cleanup);

describe("CompanyForm filled from the A1 certificate", () => {
  it("reads the CNPJ from the certificate, then fills the rest from the Receita", async () => {
    renderForm();
    const file = await readCertificate();
    expect(await screen.findByText(/Read from the certificate of EMPRESA EXEMPLO LTDA, valid until/)).toBeTruthy();
    expect(screen.getByText(/state registration and the tax regime are not in the certificate/)).toBeTruthy();
    const sent = api.state.inspected[0];
    expect(sent.get("file")).toBe(file);
    expect(sent.get("password")).toBe(PASSWORD);
    expect(input(/CNPJ/i).value).toBe("11.222.333/0001-81");
    expect(api.state.lookups).toEqual([VALID]);
    expect(await screen.findByText("We found: EMPRESA EXEMPLO LTDA · SAO PAULO/SP · MEI")).toBeTruthy();
    await waitFor(() => expect(continueButton().disabled).toBe(false));
  });

  it("keeps the same certificate, with its password, ready for the last step", async () => {
    renderForm();
    const file = await readCertificate();
    await screen.findByText(/We found/);
    await waitFor(() => expect(continueButton().disabled).toBe(false));
    fireEvent.click(continueButton());
    fireEvent.click(continueButton());
    fireEvent.click(screen.getByRole("button", { name: "Create company" }));
    expect(await screen.findByText(/already here, with its password/)).toBeTruthy();
    expect(screen.getByText("empresa.pfx")).toBeTruthy();
    expect(input(/Certificate password/i).value).toBe(PASSWORD);
    fireEvent.click(screen.getByRole("button", { name: "Upload certificate" }));
    await waitFor(() => expect(api.state.uploaded).toHaveLength(1));
    expect(api.state.uploaded[0].companyId).toBe("company-9");
    expect(api.state.uploaded[0].body.get("file")).toBe(file);
  });

  it("uses the legal name from the certificate when the Receita is down", async () => {
    api.state.lookup = () => Promise.reject(new ApiError(503, "down", "CNPJ_LOOKUP_UNAVAILABLE"));
    renderForm();
    await readCertificate();
    expect(await screen.findByText(/Receita lookup is down/)).toBeTruthy();
    expect(input(/legal name/i).value).toBe("EMPRESA EXEMPLO LTDA");
  });

  it("goes on by hand when the CNPJ is too new for the Receita", async () => {
    api.state.lookup = () => Promise.reject(new ApiError(404, "no", "CNPJ_NOT_FOUND"));
    renderForm();
    await readCertificate();
    await screen.findByText(/could not find this CNPJ at the Receita/);
    expect(input(/legal name/i).value).toBe("EMPRESA EXEMPLO LTDA");
    await waitFor(() => expect(continueButton().disabled).toBe(false));
  });

  it("warns about an expired certificate and does not carry it to the last step", async () => {
    api.state.inspect = () => Promise.resolve({ ...identity, expired: true, validUntil: "2026-03-01T12:00:00.000Z" });
    renderForm();
    await readCertificate();
    expect(await screen.findByText(/This certificate expired on/)).toBeTruthy();
    await screen.findByText(/We found/);
    await waitFor(() => expect(continueButton().disabled).toBe(false));
    fireEvent.click(continueButton());
    fireEvent.click(continueButton());
    fireEvent.click(screen.getByRole("button", { name: "Create company" }));
    expect(await screen.findByText("Drop the certificate here")).toBeTruthy();
    expect(screen.queryByText(/already here, with its password/)).toBeNull();
    expect(input(/Certificate password/i).value).toBe("");
  });

  it("forgets the certificate when another CNPJ is typed", async () => {
    renderForm();
    await readCertificate();
    await screen.findByText(/Read from the certificate/);
    fireEvent.change(input(/CNPJ/i), { target: { value: "11444777000161" } });
    expect(screen.queryByText(/Read from the certificate/)).toBeNull();
    expect(screen.getByRole("button", { name: "Fill from the A1 certificate" })).toBeTruthy();
  });

  it("explains a certificate without a CNPJ and fills nothing", async () => {
    api.state.inspect = () => Promise.reject(new ApiError(422, "Certificate does not carry a CNPJ", "ERROR_CERTIFICATE_WITHOUT_CNPJ"));
    renderForm();
    await readCertificate();
    expect(await screen.findByText(/carries no CNPJ \(it looks like an e-CPF\)/)).toBeTruthy();
    expect(input(/CNPJ/i).value).toBe("");
    expect(api.state.lookups).toEqual([]);
  });

  it("explains a wrong password", async () => {
    api.state.inspect = () => Promise.reject(new ApiError(422, "Certificate is invalid", "ERROR_CERTIFICATE_INVALID"));
    renderForm();
    await readCertificate();
    expect(await screen.findByText(messages.CompanyDetail.certErr.invalid)).toBeTruthy();
  });
});
