// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ShelfLabelsPage from "@/app/(dashboard)/app/products/labels/page";
import type { ProductFavorite } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ companies: vi.fn(), list: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  collectAll: async () => mocks.companies(),
  productFavorites: { list: mocks.list },
}));

const t = messages.Products.labels;
const product = (id: string, description: string, code: string, gtin: string | null, unitPrice: number): ProductFavorite => ({ id, companyId: "c1", description, code, gtin, ncm: "61091000", cest: null, cfop: "5102", unit: "UN", unitPrice, csosn: null, origin: null, createdAt: "2026-11-01T00:00:00Z" });
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><ShelfLabelsPage /></NextIntlClientProvider>);

beforeEach(() => {
  mocks.companies.mockReset(); mocks.list.mockReset();
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
  mocks.list.mockResolvedValue([product("p1", "Camiseta", "CAM-1", "7891234567895", 49.9), product("p2", "Boné", "BON-1", null, 30)]);
});
afterEach(cleanup);

describe("Shelf labels page", () => {
  it("prints the chosen copies with the price and the barcode of each product", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: t.listLabel });
    expect(within(list).getByText(/EAN-13 7891234567895/)).toBeTruthy();
    expect(within(list).getByText(/Internal code BON-1/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("How many labels of Camiseta"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("How many labels of Boné"), { target: { value: "1" } });
    const sheet = within(await screen.findByTestId("labels-sheet"));
    expect(sheet.getAllByText("Camiseta")).toHaveLength(2);
    expect(sheet.getAllByRole("img", { name: "Barcode of Camiseta: 7891234567895" })).toHaveLength(2);
    expect(sheet.getByRole("img", { name: "Barcode of Boné: BON-1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Print 3 labels/ })).toBeTruthy();
  });

  it("picks one of each shown product and caps the copies", async () => {
    renderPage();
    await screen.findByRole("list", { name: t.listLabel });
    fireEvent.change(screen.getByLabelText(t.search), { target: { value: "bon" } });
    fireEvent.click(screen.getByRole("button", { name: "One of each (1)" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Print 1 label/ })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("How many labels of Boné"), { target: { value: "500" } });
    expect((screen.getByLabelText("How many labels of Boné") as HTMLInputElement).value).toBe("100");
  });
});
