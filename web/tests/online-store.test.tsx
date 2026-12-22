// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OnlineStorePage from "@/app/(dashboard)/app/online-store/page";
import { onlineOrderToNfeForm, spread, unmatchedItems, type OnlineOrder } from "@/lib/online-store";
import { permissionForPath } from "@/lib/route-permissions";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ orders: vi.fn(), connections: vi.fn(), connect: vi.fn(), setStatus: vi.fn(), companies: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  onlineStore: { connections: mocks.connections, connect: mocks.connect, disconnect: vi.fn(), orders: mocks.orders, order: vi.fn(), setStatus: mocks.setStatus, linkNote: vi.fn() },
  companies: { list: mocks.companies },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "test" }) }));

const t = messages.OnlineStore;
const order = (over: Partial<OnlineOrder> = {}): OnlineOrder => ({
  id: "o1", companyId: "co", connectionId: "c1", externalId: "871", externalNumber: "1042", status: "pending",
  customer: { name: "Ana Lima", taxId: "52998224725", email: "ana@example.com", street: "Rua 9", number: "120", complement: "Apto 3", district: "Setor Oeste", zip: "74120020", city: "Goiânia", state: "GO" },
  items: [
    { productId: "p1", sku: "CAM-P", description: "Camiseta P", ncm: "61091000", cfop: "5102", unit: "UN", quantity: 2, unitPrice: 59.9 },
    { productId: null, sku: null, description: "Novo", ncm: "", cfop: "5102", unit: "UN", quantity: 1, unitPrice: 35 },
  ],
  shippingCents: 1850, discountCents: 500, totalCents: 16830, nfeDocumentId: null, paidAt: "2026-12-20T14:00:00Z", createdAt: "2026-12-20T14:01:00Z", ...over,
});
const renderUI = (node: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.orders.mockResolvedValue([order()]);
  mocks.connections.mockResolvedValue([{ id: "c1", companyId: "co", platform: "nuvemshop", storeId: "123", lastEventAt: null, createdAt: "2026-12-20T12:00:00Z", webhookUrl: "https://api.example.com/v1/online-stores/inbound/abc" }]);
  mocks.companies.mockResolvedValue({ items: [{ id: "co", legalName: "Loja LTDA", tradeName: "Loja" }], hasMore: false, nextCursor: null });
});
afterEach(cleanup);

describe("store order to NF-e", () => {
  it("spreads the shipping and the discount over the lines by value", () => {
    expect(spread(1850, [11980, 3500])).toEqual([1431, 419]);
    expect(spread(0, [100, 200])).toEqual([0, 0]);
  });

  it("fills the recipient and the items, and the payment adds up to the order", () => {
    const form = onlineOrderToNfeForm(order());
    expect(form.recipient).toMatchObject({ taxId: "52998224725", name: "Ana Lima", complement: "Apto 3", state: "GO", cityCode: "" });
    expect(form.items[0]).toMatchObject({ code: "CAM-P", quantity: "2", unitPrice: "59,90", freight: "14,31", discount: "3,86" });
    expect(form.items[1]).toMatchObject({ code: "", ncm: "", freight: "4,19", discount: "1,14" });
    expect(form.payments[0].amount).toBe("168,30");
    expect(unmatchedItems(order())).toHaveLength(1);
  });

  it("opens the page to whoever may view NF-e", () => {
    expect(permissionForPath("/app/online-store")).toBe("nfe.documents.view");
  });
});

describe("Online store page", () => {
  it("shows the store's notice address and the pending orders with a link to the NF-e", async () => {
    renderUI(<OnlineStorePage />);
    const table = within(await screen.findByRole("table"));
    expect(table.getByText("Order 1042 · Ana Lima")).toBeTruthy();
    expect(table.getByText("1 item without a saved product")).toBeTruthy();
    expect(table.getByRole("link", { name: "Issue an NF-e for order 1042" }).getAttribute("href")).toBe("/app/nfe/new?type=nfe&online=o1");
    expect((await screen.findByTestId("store-connection")).textContent).toContain("https://api.example.com/v1/online-stores/inbound/abc");
  });

  it("ignores an order", async () => {
    mocks.setStatus.mockResolvedValue(order({ status: "ignored" }));
    renderUI(<OnlineStorePage />);
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "Ignore order 1042" }));
    await waitFor(() => expect(mocks.setStatus).toHaveBeenCalledWith("o1", "ignored"));
    expect(await screen.findByText(t.ignored)).toBeTruthy();
  });

  it("connects a store with its number, token and secret", async () => {
    mocks.connect.mockResolvedValue({});
    renderUI(<OnlineStorePage />);
    await screen.findByRole("table");
    await waitFor(() => expect(mocks.companies).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText(t.store.storeId), { target: { value: "4567" } });
    fireEvent.change(screen.getByLabelText(t.store.accessToken), { target: { value: "token-1234567890" } });
    fireEvent.change(screen.getByLabelText(t.store.appSecret), { target: { value: "secret-1234567890" } });
    fireEvent.click(screen.getByRole("button", { name: t.store.save }));
    await waitFor(() => expect(mocks.connect).toHaveBeenCalledWith({ companyId: "co", storeId: "4567", accessToken: "token-1234567890", appSecret: "secret-1234567890" }));
  });
});
