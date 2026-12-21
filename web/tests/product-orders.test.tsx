// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OrdersPage from "@/app/(dashboard)/app/orders/page";
import { OrderForm } from "@/components/orders/order-form";
import { lineTotal, orderToNfceForm, orderToNfeForm, orderTotal, type ProductOrder } from "@/lib/product-orders";
import { permissionForPath } from "@/lib/route-permissions";
import type { Company, ProductFavorite } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), setStatus: vi.fn(), remove: vi.fn(), companies: vi.fn(), products: vi.fn(),
  success: vi.fn(), error: vi.fn(),
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return {
    ...api,
    productOrders: { list: mocks.list, get: vi.fn(), create: mocks.create, update: mocks.update, setStatus: mocks.setStatus, linkNote: vi.fn(), remove: mocks.remove },
    companies: { list: mocks.companies },
    productFavorites: { ...api.productFavorites, list: mocks.products },
  };
});
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "test" }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));

const t = messages.Orders;
const company = { id: "co", legalName: "Loja LTDA", tradeName: "Loja" } as unknown as Company;
const shirt: ProductFavorite = { id: "p1", companyId: "co", description: "Camiseta", code: "CAM-1", gtin: null, ncm: "61091000", cest: null, cfop: "5102", unit: "UN", unitPrice: 49.9, csosn: null, origin: null, stockQuantity: 2, createdAt: "2026-11-01T00:00:00Z" };
const order = (over: Partial<ProductOrder> = {}): ProductOrder => ({
  id: "o1", companyId: "co", number: 7,
  customer: { name: "Mercado Boa Vista", taxId: "11222333000181", email: "compras@example.com", phone: null, street: "Rua A", number: "10", district: "Centro", zip: "74000000", cityCode: "5208707", city: "Goiânia", state: "GO" },
  items: [{ productId: "p1", code: "CAM-1", gtin: null, description: "Camiseta", ncm: "61091000", cfop: "5102", unit: "UN", quantity: 3, unitPrice: 49.9, discount: 9.7 }],
  total: 140, totalCents: 14000, notes: "Entregar cedo", deliveryDate: "2027-01-10", status: "open", nfeDocumentId: null, invoicedAt: null,
  createdAt: "2026-12-20T12:00:00Z", updatedAt: "2026-12-20T12:00:00Z", ...over,
});
const renderUI = (node: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of [mocks.list, mocks.create, mocks.update, mocks.setStatus, mocks.remove, mocks.companies, mocks.products, mocks.success, mocks.error]) mock.mockReset();
  mocks.list.mockResolvedValue({ items: [order(), order({ id: "o2", number: 6, status: "invoiced", nfeDocumentId: "doc-9" })], total: 2 });
  mocks.companies.mockResolvedValue({ items: [company], hasMore: false, nextCursor: null });
  mocks.products.mockResolvedValue([shirt]);
});
afterEach(cleanup);

describe("order to note", () => {
  it("adds the lines with their discounts", () => {
    expect(lineTotal({ quantity: 3, unitPrice: 49.9, discount: 9.7 })).toBe(140);
    expect(orderTotal([{ quantity: 3, unitPrice: 49.9, discount: 9.7 }, { quantity: 0.5, unitPrice: 10, discount: 0 }])).toBe(145);
  });

  it("fills the NF-e with the recipient, the items and one payment of the total", () => {
    const form = orderToNfeForm(order());
    expect(form.recipient).toMatchObject({ taxId: "11222333000181", name: "Mercado Boa Vista", city: "Goiânia", state: "GO", cityCode: "5208707" });
    expect(form.items[0]).toMatchObject({ code: "CAM-1", quantity: "3", unitPrice: "49,90", discount: "9,70" });
    expect(form.payments[0].amount).toBe("140,00");
    expect(form.additionalInfo).toBe("Entregar cedo");
  });

  it("fills the NFC-e with the consumer only", () => {
    const form = orderToNfceForm(order());
    expect(form.consumer).toEqual({ taxId: "11222333000181", name: "Mercado Boa Vista", email: "compras@example.com" });
    expect(form.items).toHaveLength(1);
  });

  it("opens the orders page to whoever may view NF-e", () => {
    expect(permissionForPath("/app/orders")).toBe("nfe.documents.view");
  });
});

describe("Orders page", () => {
  it("lists the orders and links each open one to a new NF-e or NFC-e", async () => {
    renderUI(<OrdersPage />);
    const table = within(await screen.findByRole("table"));
    expect(table.getByText("Order 7 · Mercado Boa Vista")).toBeTruthy();
    expect(table.getByRole("link", { name: "Issue an NF-e for order 7" }).getAttribute("href")).toBe("/app/nfe/new?type=nfe&order=o1");
    expect(table.getByRole("link", { name: "Issue a NFC-e for order 7" }).getAttribute("href")).toBe("/app/nfe/new?type=nfce&order=o1");
    expect(table.getByRole("link", { name: t.viewNote }).getAttribute("href")).toBe("/app/nfe/doc-9");
  });

  it("accepts an order", async () => {
    mocks.setStatus.mockResolvedValue(order({ status: "accepted" }));
    renderUI(<OrdersPage />);
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "Accept order 7" }));
    await waitFor(() => expect(mocks.setStatus).toHaveBeenCalledWith("o1", "accepted"));
  });
});

describe("OrderForm", () => {
  it("saves the customer and a saved product, warning when the stock is short", async () => {
    mocks.create.mockResolvedValue(order());
    const onSaved = vi.fn();
    renderUI(<OrderForm open order={null} companies={[company]} onClose={() => {}} onSaved={onSaved} />);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(t.form.name), { target: { value: "Mercado Boa Vista" } });
    await waitFor(() => expect(mocks.products).toHaveBeenCalledWith("co", expect.anything()));
    fireEvent.click(await dialog.findByRole("button", { name: t.form.add }));
    fireEvent.change(dialog.getByLabelText(t.form.product), { target: { value: "p1" } });
    fireEvent.change(dialog.getByLabelText(t.form.quantity), { target: { value: "3" } });
    expect(dialog.getByText("Only 2 UN in stock.")).toBeTruthy();
    expect(dialog.getByTestId("order-total").textContent).toContain("149.70");
    fireEvent.click(dialog.getByRole("button", { name: t.form.save }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith({
      companyId: "co",
      customer: { name: "Mercado Boa Vista" },
      items: [{ productId: "p1", code: "CAM-1", description: "Camiseta", ncm: "61091000", cfop: "5102", unit: "UN", quantity: 3, unitPrice: 49.9 }],
    }));
    expect(onSaved).toHaveBeenCalled();
  });
});
