// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReportsPage from "@/app/(dashboard)/app/reports/page";
import type { RevenueReport } from "@/lib/reports";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ revenue: vi.fn(), companies: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "live" }) }));
vi.mock("@/lib/api", async (original) => ({
  ...await original<typeof import("@/lib/api")>(),
  companies: { list: mocks.companies },
}));
vi.mock("@/lib/reports", async (original) => ({
  ...await original<typeof import("@/lib/reports")>(),
  reports: { revenue: mocks.revenue },
}));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.save }));

const zero = { count: 0, amountCents: 0 };
const report: RevenueReport = {
  from: "2026-12-01", to: "2026-12-06", timezone: "America/Sao_Paulo", companyId: null, type: "all",
  totals: { count: 3, amountCents: 61000, byType: { nfse: { count: 1, amountCents: 20000 }, nfe: { count: 1, amountCents: 31000 }, nfce: { count: 1, amountCents: 10000 } } },
  byMonth: [{ month: "2026-12", count: 3, amountCents: 61000, byType: { nfse: { count: 1, amountCents: 20000 }, nfe: { count: 1, amountCents: 31000 }, nfce: { count: 1, amountCents: 10000 } } }],
  byCustomer: [{ taxId: "11222333000181", name: "Loja X", count: 1, amountCents: 31000 }, { taxId: null, name: null, count: 2, amountCents: 30000 }],
  byItem: [{ kind: "product", code: "CAM-01", description: "Camiseta", quantity: 4, count: 2, amountCents: 40000 }],
  truncated: false,
};
const t = messages.Reports;
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><ReportsPage /></NextIntlClientProvider>);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-06T15:00:00Z"));
  mocks.revenue.mockReset().mockResolvedValue(report);
  mocks.companies.mockReset().mockResolvedValue({ items: [{ id: "c1", legalName: "Ana ME", tradeName: "" }], hasMore: false, nextCursor: null });
  mocks.save.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Reports page", () => {
  it("asks this month by default and shows the totals and the months", async () => {
    renderPage();
    const totals = within(await screen.findByTestId("report-totals"));
    expect(totals.getByText(/R\$\s?610\.00/)).toBeTruthy();
    expect(totals.getByText("3")).toBeTruthy();
    expect(mocks.revenue).toHaveBeenCalledWith({ from: "2026-12-01", to: "2026-12-06", companyId: "", type: "all" }, expect.anything());
    expect(within(screen.getByRole("table")).getByText(/december 2026/i)).toBeTruthy();
  });

  it("filters by company, type and period", async () => {
    renderPage();
    await screen.findByTestId("report-totals");
    await screen.findByRole("option", { name: "Ana ME" });
    fireEvent.change(screen.getByLabelText(t.filter.company), { target: { value: "c1" } });
    fireEvent.change(screen.getByLabelText(t.filter.type), { target: { value: "nfce" } });
    fireEvent.change(screen.getByLabelText(t.filter.period), { target: { value: "lastYear" } });
    await waitFor(() => expect(mocks.revenue).toHaveBeenLastCalledWith({ from: "2025-01-01", to: "2025-12-31", companyId: "c1", type: "nfce" }, expect.anything()));
  });

  it("shows customers (the unidentified ones together) and items, and downloads CSV and Excel", async () => {
    renderPage();
    await screen.findByTestId("report-totals");
    fireEvent.click(screen.getByRole("tab", { name: t.tab.byCustomer }));
    const customers = within(screen.getByRole("table"));
    expect(customers.getByText("Loja X")).toBeTruthy();
    expect(customers.getByText(t.anonymous)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.downloadCsv }));
    expect(mocks.save).toHaveBeenLastCalledWith(expect.any(Blob), "faturamento-2026-12-01-a-2026-12-06-by-customer.csv");
    const csv = await (mocks.save.mock.calls[0][0] as Blob).text();
    expect(csv).toContain("Loja X;11222333000181;1;310");
    fireEvent.click(screen.getByRole("tab", { name: t.tab.byItem }));
    expect(within(screen.getByRole("table")).getByText("Camiseta")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.downloadXlsx }));
    const [blob, name] = mocks.save.mock.calls[1] as [Blob, string];
    expect(name).toBe("faturamento-2026-12-01-a-2026-12-06.xlsx");
    expect(blob.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  });

  it("says when there is nothing in the period, without download buttons", async () => {
    mocks.revenue.mockResolvedValue({ ...report, totals: { count: 0, amountCents: 0, byType: { nfse: zero, nfe: zero, nfce: zero } }, byMonth: [], byCustomer: [], byItem: [] });
    renderPage();
    expect(await screen.findByText(t.emptyTitle)).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.downloadXlsx })).toBeNull();
  });
});
