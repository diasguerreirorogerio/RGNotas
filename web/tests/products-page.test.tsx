// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductsPage from "@/app/(dashboard)/app/products/page";
import type { ProductFavorite, ProductImportResult } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ list: vi.fn(), remove: vi.fn(), companies: vi.fn(), importSheet: vi.fn(), saveBlob: vi.fn() }));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.saveBlob }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return {
    ...api,
    collectAll: async () => mocks.companies(),
    productFavorites: { list: mocks.list, save: vi.fn(), remove: mocks.remove, importSheet: mocks.importSheet },
  };
});

const product = (id: string, description: string, code: string): ProductFavorite => ({ id, companyId: "c1", description, code, gtin: null, ncm: "61091000", cest: null, cfop: "5102", unit: "UN", unitPrice: 49.9, csosn: null, origin: null, createdAt: "2026-11-01T00:00:00Z" });
const t = messages.Products;
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><ProductsPage /></NextIntlClientProvider>);

beforeEach(() => {
  localStorage.clear();
  mocks.list.mockReset(); mocks.remove.mockReset(); mocks.importSheet.mockReset(); mocks.saveBlob.mockReset();
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
  mocks.list.mockResolvedValue([product("p1", "Camiseta", "CAM-1"), product("p2", "Calça", "CAL-2")]);
});
afterEach(cleanup);

describe("Products page", () => {
  it("lists the saved products of the company and searches by name or code", async () => {
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(table.getByText("Camiseta")).toBeTruthy();
    expect(table.getAllByText("6109.10.00")).toHaveLength(2);
    expect(mocks.list).toHaveBeenCalledWith("c1", expect.anything());
    fireEvent.change(screen.getByLabelText(t.search.label), { target: { value: "cal-2" } });
    await waitFor(() => expect(within(screen.getByRole("table")).queryByText("Camiseta")).toBeNull());
    expect(within(screen.getByRole("table")).getByText("Calça")).toBeTruthy();
  });

  it("asks before removing a product", async () => {
    mocks.remove.mockResolvedValue(undefined);
    renderPage();
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "Delete Camiseta" }));
    expect(mocks.remove).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: t.remove.confirm }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("c1", "p1"));
    await waitFor(() => expect(within(screen.getByRole("table")).queryByText("Camiseta")).toBeNull());
  });

  it("explains the empty list", async () => {
    mocks.list.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(t.empty.title)).toBeTruthy();
  });

  const preview = (over: Partial<ProductImportResult> = {}): ProductImportResult => ({
    dryRun: true,
    totals: { rows: 4, created: 2, updated: 1, invalid: 1, duplicate: 0 },
    existing: 2, limit: 500, overLimit: false, unknownColumns: ["Estoque"],
    rows: [
      { line: 2, status: "created", description: "Boné", code: null, ncm: "65050090", cfop: null, unit: "UN", unitPrice: 30, errors: [] },
      { line: 5, status: "invalid", description: "Meia", code: null, ncm: "12", cfop: null, unit: null, unitPrice: null, errors: [{ field: "ncm", code: "invalid" }, { field: "preco", code: "required" }] },
    ],
    ...over,
  });
  const sheet = new File(["descricao;ncm;preco"], "produtos.csv", { type: "text/csv" });

  it("previews a spreadsheet, shows the problems and saves after confirming", async () => {
    mocks.importSheet.mockResolvedValueOnce(preview()).mockResolvedValueOnce({ ...preview(), dryRun: false });
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: t.import.open }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByTestId("product-sheet-input"), { target: { files: [sheet] } });
    await waitFor(() => expect(mocks.importSheet).toHaveBeenCalledWith("c1", sheet, true));
    expect(await dialog.findByText("2 new products, 1 updated and 1 row with a problem.")).toBeTruthy();
    expect(dialog.getByText("Ignored columns: Estoque.")).toBeTruthy();
    expect(dialog.getByText(/invalid NCM; price is missing/)).toBeTruthy();
    mocks.list.mockResolvedValue([product("p1", "Camiseta", "CAM-1"), product("p3", "Boné", "")]);
    fireEvent.click(dialog.getByRole("button", { name: "Save 3 products" }));
    await waitFor(() => expect(mocks.importSheet).toHaveBeenLastCalledWith("c1", sheet, false));
    expect(await screen.findByText("Spreadsheet imported: 2 new products and 1 updated.")).toBeTruthy();
    await waitFor(() => expect(within(screen.getByRole("table")).getByText("Boné")).toBeTruthy());
  });

  it("does not save past the product limit", async () => {
    mocks.importSheet.mockResolvedValue(preview({ overLimit: true }));
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: t.import.open }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByTestId("product-sheet-input"), { target: { files: [sheet] } });
    expect(await dialog.findByText(/A company can have up to 500 products/)).toBeTruthy();
    expect((dialog.getByRole("button", { name: "Save 3 products" }) as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.importSheet).toHaveBeenCalledTimes(1);
  });

  it("explains a file without the required columns", async () => {
    const { ApiError } = await import("@/lib/api");
    mocks.importSheet.mockRejectedValue(new ApiError(400, "missing", "PRODUCT_IMPORT_COLUMNS_MISSING"));
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: t.import.open }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByTestId("product-sheet-input"), { target: { files: [sheet] } });
    expect(await dialog.findByText(messages.ApiErrors.product_import_columns_missing)).toBeTruthy();
  });

  it("downloads the template and exports the catalog as .xlsx", async () => {
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: t.export }));
    expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), "produtos-acme.xlsx");
    fireEvent.click(screen.getByRole("button", { name: t.import.open }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: t.import.template }));
    expect(mocks.saveBlob).toHaveBeenLastCalledWith(expect.any(Blob), "modelo-produtos.xlsx");
  });
});
