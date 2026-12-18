// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InventoryPage from "@/app/(dashboard)/app/products/inventory/page";
import type { Inventory } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ inventory: vi.fn(), companies: vi.fn(), saveBlob: vi.fn() }));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.saveBlob }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, collectAll: async () => mocks.companies(), productFavorites: { inventory: mocks.inventory } };
});

const t = messages.Products.inventory;
const result = (over: Partial<Inventory> = {}): Inventory => ({
  date: "2025-12-31", asOf: "2026-01-01T03:00:00.000Z", totalValue: 64.05, withoutCost: 1, negative: 0,
  lines: [
    { productId: "p1", description: "Camiseta", code: "CAM", ncm: "61091000", unit: "UN", quantity: 3, unitCost: 21.35, total: 64.05 },
    { productId: "p2", description: "Boné", code: "", ncm: "65050090", unit: "UN", quantity: 2, unitCost: null, total: null },
  ],
  ...over,
});
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><InventoryPage /></NextIntlClientProvider>);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-10T12:00:00Z"));
  mocks.inventory.mockReset(); mocks.saveBlob.mockReset();
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
  mocks.inventory.mockImplementation(async (_c: string, date: string) => result({ date }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Inventory page", () => {
  it("shows the last 31/12 valued at cost, warns about products without cost and downloads the spreadsheet", async () => {
    renderPage();
    const sheet = within(await screen.findByTestId("inventory-sheet"));
    expect(mocks.inventory).toHaveBeenCalledWith("c1", "2025-12-31", expect.anything());
    expect(sheet.getByText("Inventory of Acme on 31/12/2025")).toBeTruthy();
    expect(sheet.getAllByText(t.noCost).length).toBeGreaterThan(0);
    expect(screen.getByTestId("inventory-total").textContent).toContain("64.05");
    expect(screen.getByText(/1 product has no cost/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.download }));
    expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), "inventario-acme-2025-12-31.xlsx");
  });

  it("asks again for another day and says when the day has not ended", async () => {
    renderPage();
    await screen.findByTestId("inventory-sheet");
    mocks.inventory.mockResolvedValueOnce(result({ date: "2026-03-10", asOf: "2026-03-10T12:00:00.000Z" }));
    fireEvent.change(screen.getByLabelText(t.date), { target: { value: "2026-03-10" } });
    await waitFor(() => expect(mocks.inventory).toHaveBeenLastCalledWith("c1", "2026-03-10", expect.anything()));
    expect(await screen.findByText(/That day has not ended yet/)).toBeTruthy();
  });

  it("explains an empty day", async () => {
    mocks.inventory.mockResolvedValue(result({ lines: [], totalValue: 0, withoutCost: 0 }));
    renderPage();
    expect(await screen.findByText(t.empty.title)).toBeTruthy();
  });
});
