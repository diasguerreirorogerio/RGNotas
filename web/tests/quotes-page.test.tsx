// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QuotesPage from "@/app/(dashboard)/app/quotes/page";
import QuoteSheetPage from "@/app/(dashboard)/app/quotes/[id]/page";
import type { Quote } from "@/lib/api";
import { proxyRoutes } from "@/lib/proxy-routes";
import { permissionForPath } from "@/lib/route-permissions";
import type { Company } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), setStatus: vi.fn(), remove: vi.fn(), companies: vi.fn(), company: vi.fn(),
  success: vi.fn(), error: vi.fn(), canEdit: true,
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "q1" }) }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  quotes: { list: mocks.list, get: mocks.get, create: mocks.create, update: mocks.update, setStatus: mocks.setStatus, remove: mocks.remove },
  companies: { list: mocks.companies, get: mocks.company },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => mocks.canEdit, fiscalEnvironment: "test" }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));

const t = messages.Quotes;
const isProxyAllowed = (path: string, method: string) => proxyRoutes.some(([pattern, methods]) => pattern.test(path) && methods.includes(method));
const company = { id: "co", legalName: "Example LTDA", tradeName: "Example", taxId: "11222333000181", address: { street: "Rua A", number: "10", city: "São Paulo", state: "SP" }, defaultServiceCode: "010101" } as unknown as Company;
const quote = (over: Partial<Quote> = {}): Quote => ({
  id: "q1", companyId: "co", number: 3,
  customer: { name: "Maria Souza", taxId: "52998224725", email: "maria@example.com", city: "Campinas", state: "SP" },
  service: { description: "Website redesign", code: "010101", municipalityCode: null },
  amount: 1500, amountCents: 150000, notes: "50% upfront", validUntil: "2026-12-31", expired: false,
  status: "open", invoiceId: null, invoicedAt: null, createdAt: "2026-12-01T12:00:00Z", updatedAt: "2026-12-01T12:00:00Z", ...over,
});
const table = () => within(screen.getByRole("table"));
const renderUI = (node: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of [mocks.list, mocks.get, mocks.create, mocks.update, mocks.setStatus, mocks.remove, mocks.companies, mocks.company, mocks.success, mocks.error]) mock.mockReset();
  mocks.canEdit = true;
  mocks.list.mockResolvedValue({ items: [quote(), quote({ id: "q2", number: 2, status: "invoiced", invoiceId: "inv-9", customer: { ...quote().customer, name: "João" } }), quote({ id: "q3", number: 1, status: "accepted", expired: true, customer: { ...quote().customer, name: "Ana" } })], total: 3 });
  mocks.companies.mockResolvedValue({ items: [company], hasMore: false, nextCursor: null });
  mocks.company.mockResolvedValue(company);
});
afterEach(cleanup);

describe("Quotes routing", () => {
  it("opens the page with the invoice view permission and lets the proxy through only the quote calls", () => {
    expect(permissionForPath("/app/quotes")).toBe("nfse.invoices.view");
    expect(permissionForPath("/app/quotes/q1")).toBe("nfse.invoices.view");
    expect(isProxyAllowed("quotes", "POST")).toBe(true);
    expect(isProxyAllowed("quotes/q1", "PUT")).toBe(true);
    expect(isProxyAllowed("quotes/q1/invoice", "POST")).toBe(true);
    expect(isProxyAllowed("quotes/q1/status", "GET")).toBe(false);
    expect(isProxyAllowed("quotes/q1/other", "POST")).toBe(false);
  });
});

describe("Quotes page", () => {
  it("lists the quotes with their status, the issue link and the invoice of an invoiced one", async () => {
    renderUI(<QuotesPage />);
    await screen.findByRole("table");
    expect(mocks.list).toHaveBeenCalledWith({ status: undefined, limit: 50, offset: 0 });
    expect(table().getByRole("link", { name: t.issueFor.replace("{number}", "3") }).getAttribute("href")).toBe("/app/invoices/new?quote=q1");
    expect(table().getByRole("link", { name: /View invoice/ }).getAttribute("href")).toBe("/app/invoices/inv-9");
    expect(table().getByText(t.status.expired)).toBeTruthy();
    expect(table().getByText(t.status.invoiced)).toBeTruthy();
  });

  it("filters by status", async () => {
    renderUI(<QuotesPage />);
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("tab", { name: t.tab.accepted }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith({ status: "accepted", limit: 50, offset: 0 }));
  });

  it("marks an open quote as accepted and reopens an accepted one", async () => {
    mocks.setStatus.mockResolvedValue(quote({ status: "accepted" }));
    renderUI(<QuotesPage />);
    await screen.findByRole("table");
    fireEvent.click(table().getByRole("button", { name: t.acceptFor.replace("{number}", "3") }));
    await waitFor(() => expect(mocks.setStatus).toHaveBeenCalledWith("q1", "accepted"));
    expect(mocks.success).toHaveBeenCalledWith(t.accepted);
    fireEvent.click(table().getByRole("button", { name: t.reopenFor.replace("{number}", "1") }));
    await waitFor(() => expect(mocks.setStatus).toHaveBeenCalledWith("q3", "open"));
  });

  it("deletes a quote only after confirming, and never offers it for an invoiced one", async () => {
    mocks.remove.mockResolvedValue(undefined);
    renderUI(<QuotesPage />);
    await screen.findByRole("table");
    expect(table().queryByRole("button", { name: t.removeFor.replace("{number}", "2") })).toBeNull();
    fireEvent.click(table().getByRole("button", { name: t.removeFor.replace("{number}", "3") }));
    const dialog = await screen.findByRole("dialog");
    expect(mocks.remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: t.confirmRemove }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("q1"));
  });

  it("creates a quote from the form", async () => {
    mocks.create.mockResolvedValue(quote({ id: "q9", number: 4 }));
    renderUI(<QuotesPage />);
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: t.new }));
    const dialog = await screen.findByRole("dialog");
    const fill = (label: string, value: string) => fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
    fill(t.form.customerName, "Carlos Lima");
    fill(t.form.description, "Monthly maintenance");
    fill(t.form.amount, "35000");
    fireEvent.click(within(dialog).getByRole("button", { name: t.form.save }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(mocks.create.mock.calls[0][0]).toEqual({
      companyId: "co", customer: { name: "Carlos Lima", taxId: undefined, email: undefined, city: undefined, state: undefined },
      service: { description: "Monthly maintenance", code: "010101", municipalityCode: undefined }, amountCents: 35000, notes: undefined, validUntil: undefined,
    });
    expect(mocks.success).toHaveBeenCalledWith(t.saved);
  });

  it("shows only reading to a member who cannot issue", async () => {
    mocks.canEdit = false;
    renderUI(<QuotesPage />);
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: t.new })).toBeNull();
    expect(table().queryByRole("link", { name: t.issueFor.replace("{number}", "3") })).toBeNull();
    expect(mocks.companies).not.toHaveBeenCalled();
  });
});

describe("Quote sheet", () => {
  it("shows the quote with the provider, the customer and the total, and prints it", async () => {
    mocks.get.mockResolvedValue(quote());
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    renderUI(<QuoteSheetPage />);
    await screen.findByRole("heading", { name: "Quote no. 3" });
    const sheet = within(screen.getByRole("article"));
    expect(sheet.getByText("Maria Souza")).toBeTruthy();
    expect(sheet.getByText("Website redesign")).toBeTruthy();
    expect(sheet.getByText("50% upfront")).toBeTruthy();
    await waitFor(() => expect(sheet.getByText("Example LTDA")).toBeTruthy());
    expect(screen.getByRole("link", { name: /Issue invoice/ }).getAttribute("href")).toBe("/app/invoices/new?quote=q1");
    fireEvent.click(screen.getByRole("button", { name: /Print/ }));
    expect(print).toHaveBeenCalledOnce();
  });
});
