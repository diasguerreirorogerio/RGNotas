// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductSalesPage from "@/app/(dashboard)/app/products/sales/page";
import type { ProductSalesReport } from "@/lib/product-sales";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ get: vi.fn(), companies: vi.fn(), saveBlob: vi.fn() }));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.saveBlob }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), collectAll: async () => mocks.companies() }));
vi.mock("@/lib/product-sales", async (original) => {
  const lib = await original<typeof import("@/lib/product-sales")>();
  return { ...lib, productSales: { get: mocks.get } };
});

const t = messages.Products.sales;
const report = (over: Partial<ProductSalesReport> = {}): ProductSalesReport => ({
  from: "2026-02-09", to: "2026-03-10", generatedAt: "2026-03-10T12:00:00Z", truncated: false,
  products: [
    { productId: "p1", code: "CAL", description: "Calça", unit: "UN", quantity: "1", returned: "0", amount: "90.00", notes: 1, lastSoldAt: "2026-03-01T15:00:00Z", stockQuantity: "3.0000" },
    { productId: "p2", code: "CAM", description: "Camiseta", unit: "UN", quantity: "4", returned: "1", amount: "80.00", notes: 3, lastSoldAt: "2026-03-05T15:00:00Z", stockQuantity: "8.0000" },
  ],
  idle: [
    { productId: "p3", code: "BON", description: "Boné", unit: "UN", stockQuantity: "12.0000", lastSoldAt: "2026-02-28T15:00:00Z" },
    { productId: "p4", code: "", description: "Meia", unit: "PAR", stockQuantity: null, lastSoldAt: null },
  ],
  totals: { quantityLines: 2, amount: "170.00", returnedAmount: "20.00" },
  ...over,
});
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><ProductSalesPage /></NextIntlClientProvider>);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-10T12:00:00Z"));
  mocks.get.mockReset(); mocks.saveBlob.mockReset();
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
  mocks.get.mockImplementation(async (_c: string, period: { from: string; to: string }) => report(period));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Sales by product page", () => {
  it("asks for the last 30 days and shows the best sellers, the returns and the idle products", async () => {
    renderPage();
    const sold = within(await screen.findByRole("table", { name: t.soldTitle }));
    expect(mocks.get).toHaveBeenCalledWith("c1", { from: "2026-02-09", to: "2026-03-10" }, expect.anything());
    const rows = sold.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[0].textContent)).toEqual(["CalçaCAL", "CamisetaCAM"]);
    expect(screen.getByTestId("sales-total").textContent).toContain("R$170.00");
    expect(screen.getByTestId("sales-total").textContent).toContain("R$20.00");
    const idle = within(screen.getByRole("table", { name: t.idleTitle }));
    expect(idle.getByText(/10 days ago/)).toBeTruthy();
    expect(idle.getByText(t.noSaleInYear)).toBeTruthy();
  });

  it("sorts by quantity, asks again for a new period and downloads the spreadsheet", async () => {
    renderPage();
    const sold = await screen.findByRole("table", { name: t.soldTitle });
    fireEvent.change(screen.getByLabelText(t.sortBy), { target: { value: "quantity" } });
    const first = within(sold).getAllByRole("row")[1];
    expect(within(first).getAllByRole("cell")[0].textContent).toContain("Camiseta");
    fireEvent.change(screen.getByLabelText(t.from), { target: { value: "2026-03-01" } });
    await waitFor(() => expect(mocks.get).toHaveBeenLastCalledWith("c1", { from: "2026-03-01", to: "2026-03-10" }, expect.anything()));
    fireEvent.click(await screen.findByRole("button", { name: t.download }));
    expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), "vendas-por-produto-acme-2026-03-01-a-2026-03-10.xlsx");
  });

  it("says when nothing sold and shows the API's reason for a bad period", async () => {
    mocks.get.mockResolvedValueOnce(report({ products: [], idle: [], totals: { quantityLines: 0, amount: "0.00", returnedAmount: "0.00" } }));
    renderPage();
    expect(await screen.findByText(t.emptySold.title)).toBeTruthy();
    expect(screen.getByText(t.emptyIdle.title)).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.download })).toBeNull();
    mocks.get.mockRejectedValueOnce(Object.assign(new Error("bad"), { status: 422, code: "PRODUCT_SALES_PERIOD_INVALID" }));
    fireEvent.change(screen.getByLabelText(t.to), { target: { value: "2026-03-09" } });
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
