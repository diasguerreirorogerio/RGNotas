// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PurchaseNotesPage from "@/app/(dashboard)/app/products/purchases/page";
import type { ProductImportResult, PurchaseNote, PurchaseNotePage } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ companies: vi.fn(), list: vi.fn(), sync: vi.fn(), setAutoSync: vi.fn(), requestXml: vi.fn(), xml: vi.fn(), importToProducts: vi.fn(), saveBlob: vi.fn() }));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.saveBlob }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return {
    ...api,
    collectAll: async () => mocks.companies(),
    purchaseNotes: { list: mocks.list, sync: mocks.sync, setAutoSync: mocks.setAutoSync, requestXml: mocks.requestXml, xml: mocks.xml, importToProducts: mocks.importToProducts },
  };
});

const t = messages.Products.purchases;
const note = (over: Partial<PurchaseNote> = {}): PurchaseNote => ({
  id: "n1", companyId: "c1", accessKey: "35261212345678000195550010000012341000012345", nsu: "000000000000001",
  issuerTaxId: "12345678000195", issuerName: "Fornecedor Atacado", issuedAt: "2026-12-10T10:00:00-03:00", totalAmount: "273.33",
  status: "authorized", hasFullXml: false, awarenessSentAt: null, importedAt: null, stockAddedAt: null, createdAt: "2026-12-10T13:00:00Z", ...over,
});
const pageOf = (items: PurchaseNote[]): PurchaseNotePage => ({
  items, total: items.length, page: 1, pageSize: 20,
  sync: { lastNsu: "000000000000001", maxNsu: "000000000000001", nextAllowedAt: null, autoSync: false, lastSyncedAt: null, lastResult: null, lastMessage: null },
});
const preview: ProductImportResult = {
  dryRun: true, totals: { rows: 2, created: 2, updated: 0, invalid: 0, duplicate: 0 }, existing: 0, limit: 500, overLimit: false, unknownColumns: [],
  rows: [{ line: 1, source: { file: "x.xml", item: 1 }, status: "created", description: "Farinha", code: "F1", ncm: "11010010", cfop: "5102", unit: "KG", unitPrice: 5, errors: [] }],
};
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><PurchaseNotesPage /></NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
});
afterEach(cleanup);

describe("Purchase notes page", () => {
  it("lists the notes and searches the SEFAZ only on the click", async () => {
    mocks.list.mockResolvedValue(pageOf([note()]));
    mocks.sync.mockResolvedValue({ state: pageOf([]).sync, received: 3, waited: false });
    renderPage();
    expect(within(await screen.findByRole("table")).getByText("Fornecedor Atacado")).toBeTruthy();
    expect(mocks.sync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.sync.button }));
    await waitFor(() => expect(mocks.sync).toHaveBeenCalledWith("c1"));
    expect(await screen.findByText("3 new notes came from the SEFAZ.")).toBeTruthy();
  });

  it("asks for the full XML only when the person clicks", async () => {
    mocks.list.mockResolvedValueOnce(pageOf([note()])).mockResolvedValue(pageOf([note({ hasFullXml: true, awarenessSentAt: "2026-12-17T12:00:00Z" })]));
    mocks.requestXml.mockResolvedValue({ note: note({ hasFullXml: true }), pending: false });
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(mocks.requestXml).not.toHaveBeenCalled();
    fireEvent.click(table.getByRole("button", { name: "Download the full XML of the note from Fornecedor Atacado" }));
    await waitFor(() => expect(mocks.requestXml).toHaveBeenCalledWith("c1", "n1"));
    expect(await within(screen.getByRole("table")).findByRole("button", { name: "Import into products the items of the note from Fornecedor Atacado" })).toBeTruthy();
  });

  it("previews the items first and saves them only after the confirmation", async () => {
    mocks.list.mockResolvedValue(pageOf([note({ hasFullXml: true })]));
    mocks.importToProducts.mockResolvedValueOnce(preview).mockResolvedValueOnce({ ...preview, dryRun: false });
    renderPage();
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "Import into products the items of the note from Fornecedor Atacado" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: messages.Products.importXml.checkSource }));
    await waitFor(() => expect(mocks.importToProducts).toHaveBeenCalledWith("c1", "n1", 0, true, false));
    expect(await dialog.findByText(/Farinha/)).toBeTruthy();
    expect(mocks.importToProducts).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog.getByRole("button", { name: /Save 2/ }));
    await waitFor(() => expect(mocks.importToProducts).toHaveBeenLastCalledWith("c1", "n1", 0, false, false));
  });

  it("offers nothing to do on a cancelled note", async () => {
    mocks.list.mockResolvedValue(pageOf([note({ status: "cancelled" })]));
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(table.getByText(t.status.cancelled)).toBeTruthy();
    expect(table.queryByRole("button")).toBeNull();
  });
});
