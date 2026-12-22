// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductsPage from "@/app/(dashboard)/app/products/page";
import type { ProductFavorite, ProductImportResult } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ list: vi.fn(), remove: vi.fn(), companies: vi.fn(), importSheet: vi.fn(), importXml: vi.fn(), saveBlob: vi.fn(), adjustStock: vi.fn(), stockMovements: vi.fn(), setPricing: vi.fn(), rules: vi.fn(), saveRule: vi.fn() }));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.saveBlob }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return {
    ...api,
    collectAll: async () => mocks.companies(),
    productStructure: { get: async () => ({ variants: [], kits: [] }), createVariants: vi.fn(), setKit: vi.fn() },
    productFavorites: { list: mocks.list, save: vi.fn(), remove: mocks.remove, importSheet: mocks.importSheet, importXml: mocks.importXml, adjustStock: mocks.adjustStock, stockMovements: mocks.stockMovements, setPricing: mocks.setPricing },
    priceRules: { list: mocks.rules, save: mocks.saveRule },
  };
});

const product = (id: string, description: string, code: string): ProductFavorite => ({ id, companyId: "c1", description, code, gtin: null, ncm: "61091000", cest: null, cfop: "5102", unit: "UN", unitPrice: 49.9, csosn: null, origin: null, createdAt: "2026-11-01T00:00:00Z" });
const t = messages.Products;
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><ProductsPage /></NextIntlClientProvider>);

beforeEach(() => {
  localStorage.clear();
  mocks.list.mockReset(); mocks.remove.mockReset(); mocks.importSheet.mockReset(); mocks.importXml.mockReset(); mocks.saveBlob.mockReset(); mocks.adjustStock.mockReset(); mocks.stockMovements.mockReset(); mocks.setPricing.mockReset(); mocks.rules.mockReset(); mocks.rules.mockResolvedValue([]); mocks.saveRule.mockReset();
  mocks.stockMovements.mockResolvedValue([]);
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
    expect(await screen.findByText("Import done: 2 new products and 1 updated.")).toBeTruthy();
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

  it("reads purchase XMLs with a markup, warns about the files and saves the items", async () => {
    const xmlPreview = preview({
      totals: { rows: 3, created: 2, updated: 0, invalid: 1, duplicate: 0 }, unknownColumns: [],
      rows: [
        { line: 1, source: { file: "a.xml", item: 1 }, status: "created", description: "Refrigerante 2L", code: "F-200", ncm: "22021000", cfop: "5405", unit: "CX", unitPrice: 11, errors: [] },
        { line: 2, source: { file: "a.xml", item: 2 }, status: "created", description: "Camiseta", code: "F-100", ncm: "61091000", cfop: null, unit: "UN", unitPrice: 30, errors: [] },
        { line: 3, source: { file: "b.xml", item: 4 }, status: "invalid", description: "Serviço", code: "S", ncm: "00", cfop: null, unit: "UN", unitPrice: null, errors: [{ field: "ncm", code: "invalid" }] },
      ],
      files: [
        { name: "a.xml", error: null, issuerName: "Atacadão", issuerTaxId: "11222333000181", number: "123", items: 2, otherRecipient: false },
        { name: "b.xml", error: null, issuerName: "Outro", issuerTaxId: "1", number: "9", items: 1, otherRecipient: true },
        { name: "c.xml", error: "not_nfe", issuerName: null, issuerTaxId: null, number: null, items: 0, otherRecipient: false },
      ],
    });
    mocks.importXml.mockResolvedValueOnce(xmlPreview).mockResolvedValueOnce({ ...xmlPreview, dryRun: false });
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: t.importXml.open }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(new RegExp(t.importXml.markup.replace(/[()%]/g, "."))), { target: { value: "50" } });
    const a = new File(["<NFe/>"], "a.xml"); const b = new File(["<NFe/>"], "b.xml");
    fireEvent.change(dialog.getByTestId("product-xml-input"), { target: { files: [a, b] } });
    await waitFor(() => expect(mocks.importXml).toHaveBeenCalledWith("c1", [a, b], 50, true, false));
    expect(await dialog.findByText("Refrigerante 2L · CFOP 5405")).toBeTruthy();
    expect(dialog.getByText("R$11.00")).toBeTruthy();
    expect(dialog.getByText(/b.xml: the note from Outro was issued to another CNPJ/)).toBeTruthy();
    expect(dialog.getByText("c.xml: not the XML of an NF-e (model 55).")).toBeTruthy();
    expect(dialog.getByText(/b.xml, item 4/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Save 2 products" }));
    await waitFor(() => expect(mocks.importXml).toHaveBeenLastCalledWith("c1", [a, b], 50, false, false));
    expect(await screen.findByText("Import done: 2 new products and none updated.")).toBeTruthy();
  });

  it("adds the quantities bought to the stock when asked", async () => {
    const xmlPreview = preview({
      totals: { rows: 1, created: 1, updated: 0, invalid: 0, duplicate: 0 }, unknownColumns: [],
      rows: [{ line: 1, source: { file: "a.xml", item: 1 }, status: "created", description: "Camiseta", code: "F-100", ncm: "61091000", cfop: null, unit: "UN", unitPrice: 30, stockAdd: 10, errors: [] }],
      files: [{ name: "a.xml", error: null, issuerName: "Atacadão", issuerTaxId: "11222333000181", number: "123", items: 1, otherRecipient: false }],
    });
    mocks.importXml.mockResolvedValue(xmlPreview);
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: t.importXml.open }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByLabelText(t.importXml.addToStock));
    const a = new File(["<NFe/>"], "a.xml");
    fireEvent.change(dialog.getByTestId("product-xml-input"), { target: { files: [a] } });
    await waitFor(() => expect(mocks.importXml).toHaveBeenCalledWith("c1", [a], 0, true, true));
    expect(await dialog.findByText("Camiseta · +10 to the stock")).toBeTruthy();
  });

  it("shows the stock, warns about the low ones and filters them", async () => {
    mocks.list.mockResolvedValue([
      { ...product("p1", "Camiseta", "CAM-1"), stockQuantity: 2, stockMin: 3 },
      { ...product("p2", "Calça", "CAL-2"), stockQuantity: 12.5, stockMin: 3 },
      product("p3", "Meia", "MEI-3"),
    ]);
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(table.getByText("Low")).toBeTruthy();
    expect(table.getByText(/12\.5 UN/)).toBeTruthy();
    const banner = within(screen.getByTestId("low-stock"));
    expect(banner.getByText("1 product is low on stock.")).toBeTruthy();
    fireEvent.click(banner.getByRole("button", { name: t.stock.onlyLow }));
    await waitFor(() => expect(within(screen.getByRole("table")).queryByText("Calça")).toBeNull());
    expect(within(screen.getByRole("table")).getByText("Camiseta")).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("low-stock")).getByRole("button", { name: t.stock.showAll }));
    expect(await within(screen.getByRole("table")).findByText("Meia")).toBeTruthy();
  });

  it("counts the stock of a product, with its movements", async () => {
    mocks.stockMovements.mockResolvedValue([
      { id: "m2", kind: "sale", quantity: -3, balanceAfter: 7, nfeDocumentId: "d1", note: "NFC-e 42", createdAt: "2026-12-01T13:00:00Z" },
      { id: "m1", kind: "adjustment", quantity: 10, balanceAfter: 10, nfeDocumentId: null, note: null, createdAt: "2026-11-30T13:00:00Z" },
    ]);
    mocks.adjustStock.mockImplementation(async (_c: string, _id: string, input: { quantity: number | null; min?: number | null }) => ({ ...product("p1", "Camiseta", "CAM-1"), stockQuantity: input.quantity, stockMin: input.min ?? null }));
    renderPage();
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "Stock of Camiseta" }));
    const dialog = within(screen.getByRole("dialog"));
    await waitFor(() => expect(mocks.stockMovements).toHaveBeenCalledWith("c1", "p1", expect.anything()));
    expect(await dialog.findByText("Sale")).toBeTruthy();
    expect(dialog.getByText("· NFC-e 42")).toBeTruthy();
    expect(dialog.getByText("-3")).toBeTruthy();
    expect(dialog.getByText("balance 7")).toBeTruthy();
    fireEvent.click(dialog.getByLabelText(t.stock.track));
    fireEvent.change(dialog.getByLabelText(t.stock.quantity), { target: { value: "-" } });
    expect((dialog.getByRole("button", { name: t.stock.save }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText(t.stock.quantity), { target: { value: "12.5" } });
    fireEvent.change(dialog.getByLabelText(new RegExp(t.stock.min)), { target: { value: "3" } });
    fireEvent.change(dialog.getByLabelText(new RegExp(t.stock.note)), { target: { value: " Contagem " } });
    fireEvent.click(dialog.getByRole("button", { name: t.stock.save }));
    await waitFor(() => expect(mocks.adjustStock).toHaveBeenCalledWith("c1", "p1", { quantity: 12.5, min: 3, note: "Contagem" }));
    expect(await screen.findByText("Stock of Camiseta saved.")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByText(/12\.5 UN/)).toBeTruthy();
  });

  it("shows the cost and the margin and saves a new price worked out from a margin", async () => {
    mocks.list.mockResolvedValue([{ ...product("p1", "Camiseta", "CAM-1"), costPrice: 30, unitPrice: 50 }, product("p2", "Calça", "CAL-2")]);
    mocks.setPricing.mockImplementation(async (_c: string, id: string, input: { costPrice: number | null; unitPrice: number }) => ({ ...product(id, "Camiseta", "CAM-1"), ...input }));
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(table.getByText("40%")).toBeTruthy();
    fireEvent.click(table.getByRole("button", { name: "Cost and price of Camiseta" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByTestId("pricing-margin").textContent).toContain("40% of the selling price");
    fireEvent.change(dialog.getByLabelText(t.pricing.cost), { target: { value: "60" } });
    expect(dialog.getByTestId("pricing-margin").textContent).toContain(t.pricing.belowCost);
    fireEvent.change(dialog.getByLabelText(t.pricing.targetMargin), { target: { value: "25" } });
    fireEvent.click(dialog.getByRole("button", { name: `${t.pricing.apply}: 80` }));
    fireEvent.click(dialog.getByRole("button", { name: t.pricing.save }));
    await waitFor(() => expect(mocks.setPricing).toHaveBeenCalledWith("c1", "p1", { costPrice: 60, unitPrice: 80 }));
    expect(await screen.findByText("Cost and price of Camiseta saved.")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByText("25%")).toBeTruthy();
  });

  it("saves an atacado price and a promotion, and refuses half a promotion", async () => {
    mocks.list.mockResolvedValue([product("p1", "Camiseta", "CAM-1")]);
    mocks.saveRule.mockImplementation(async (_c: string, id: string, input: Record<string, unknown>) => ({ productId: id, ...input, wholesalePrice: "40", wholesaleMinQuantity: "3", promoPrice: "35", promoStartsOn: "2026-12-20", promoEndsOn: "2026-12-24" }));
    renderPage();
    const table = within(await screen.findByRole("table"));
    fireEvent.click(table.getByRole("button", { name: "Wholesale and promotion price of Camiseta" }));
    const dialog = within(screen.getByRole("dialog"));
    const tr = t.priceRules;
    fireEvent.change(dialog.getByLabelText(tr.wholesalePrice), { target: { value: "40" } });
    fireEvent.change(dialog.getByLabelText(tr.wholesaleMin), { target: { value: "3" } });
    fireEvent.change(dialog.getByLabelText(tr.promoPrice), { target: { value: "35" } });
    expect(dialog.getByText(tr.promoHalf)).toBeTruthy();
    expect((dialog.getByRole("button", { name: tr.save }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText(tr.promoStart), { target: { value: "2026-12-20" } });
    fireEvent.change(dialog.getByLabelText(tr.promoEnd), { target: { value: "2026-12-24" } });
    fireEvent.click(dialog.getByRole("button", { name: tr.save }));
    await waitFor(() => expect(mocks.saveRule).toHaveBeenCalledWith("c1", "p1", { wholesalePrice: 40, wholesaleMinQuantity: 3, promoPrice: 35, promoStartsOn: "2026-12-20", promoEndsOn: "2026-12-24" }));
    expect(await screen.findByText("Wholesale and promotion of Camiseta saved.")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByRole("button", { name: "Wholesale and promotion price of Camiseta" }).textContent).toBe(tr.buttonSet);
  });
});
