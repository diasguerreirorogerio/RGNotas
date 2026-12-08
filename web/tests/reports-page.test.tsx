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
  previous: { from: "2026-11-25", to: "2026-11-30", totals: { count: 2, amountCents: 50000, byType: { nfse: { count: 2, amountCents: 50000 }, nfe: zero, nfce: zero } } },
  taxes: {
    nfse: { issCents: 1000, issWithheldCents: 400, federalWithheldCents: 150, notesWithoutCalculation: 1 },
    products: { approximateTaxesCents: 9020, simplesCreditCents: 600 },
  },
  simples: { available: false, reason: "company_required" },
};
const simplesReport: RevenueReport = {
  ...report,
  companyId: "c1",
  simples: {
    available: true, serviceAnnex: "III", productAnnex: "I", estimateCents: 2840, aboveCeiling: false,
    months: [{ month: "2026-12", serviceCents: 20000, productCents: 41000, rbt12Cents: 100000, monthsWithRevenue: 1, rbt12UsedCents: 1200000, serviceRate: 0.06, productRate: 0.04, estimateCents: 2840 }],
  },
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
    expect(mocks.revenue).toHaveBeenCalledWith({ from: "2026-12-01", to: "2026-12-06", companyId: "", type: "all", serviceAnnex: "III", productAnnex: "I" }, expect.anything());
    expect(within(within(screen.getByRole("tabpanel")).getByRole("table")).getByText(/december 2026/i)).toBeTruthy();
  });

  it("filters by company, type and period", async () => {
    renderPage();
    await screen.findByTestId("report-totals");
    await screen.findByRole("option", { name: "Ana ME" });
    fireEvent.change(screen.getByLabelText(t.filter.company), { target: { value: "c1" } });
    fireEvent.change(screen.getByLabelText(t.filter.type), { target: { value: "nfce" } });
    fireEvent.change(screen.getByLabelText(t.filter.period), { target: { value: "lastYear" } });
    await waitFor(() => expect(mocks.revenue).toHaveBeenLastCalledWith({ from: "2025-01-01", to: "2025-12-31", companyId: "c1", type: "nfce", serviceAnnex: "III", productAnnex: "I" }, expect.anything()));
  });

  it("shows customers (the unidentified ones together) and items, and downloads CSV and Excel", async () => {
    renderPage();
    await screen.findByTestId("report-totals");
    fireEvent.click(screen.getByRole("tab", { name: t.tab.byCustomer }));
    const customers = within(within(screen.getByRole("tabpanel")).getByRole("table"));
    expect(customers.getByText("Loja X")).toBeTruthy();
    expect(customers.getByText(t.anonymous)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.downloadCsv }));
    expect(mocks.save).toHaveBeenLastCalledWith(expect.any(Blob), "faturamento-2026-12-01-a-2026-12-06-by-customer.csv");
    const csv = await (mocks.save.mock.calls[0][0] as Blob).text();
    expect(csv).toContain("Loja X;11222333000181;1;310");
    fireEvent.click(screen.getByRole("tab", { name: t.tab.byItem }));
    expect(within(within(screen.getByRole("tabpanel")).getByRole("table")).getByText("Camiseta")).toBeTruthy();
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

  it("compares with the previous period and draws the months", async () => {
    renderPage();
    const totals = within(await screen.findByTestId("report-totals"));
    expect(totals.getByText("+22.00%")).toBeTruthy();
    expect(totals.getByText(/vs\. R\$\s?500\.00 in the previous period/)).toBeTruthy();
    expect(screen.getByTestId("report-previous").textContent).toBe("Compared with 25/11/2026 to 30/11/2026.");
    const chart = within(screen.getByTestId("revenue-chart"));
    expect(chart.getAllByText(t.chart)).toHaveLength(2);
    expect(chart.getByText(t.type.nfse)).toBeTruthy();
  });

  it("shows the taxes and asks to choose a company for the Simples estimate", async () => {
    renderPage();
    await screen.findByTestId("report-totals");
    fireEvent.click(screen.getByRole("tab", { name: t.tab.taxes }));
    expect(screen.getByText(t.taxes.issWithheld)).toBeTruthy();
    expect(screen.getByText(/R\$\s?90\.20/)).toBeTruthy();
    expect(screen.getByText(/1 NFS-e without a stored calculation/)).toBeTruthy();
    expect(screen.getByText(t.taxes.unavailable.company_required)).toBeTruthy();
  });

  it("estimates the DAS per month and asks again with another annex", async () => {
    mocks.revenue.mockResolvedValue(simplesReport);
    renderPage();
    await screen.findByTestId("report-totals");
    await screen.findByRole("option", { name: "Ana ME" });
    fireEvent.change(screen.getByLabelText(t.filter.company), { target: { value: "c1" } });
    fireEvent.click(screen.getByRole("tab", { name: t.tab.taxes }));
    const simples = within(screen.getByTestId("simples-estimate"));
    expect(simples.getAllByText(/R\$\s?28\.40/).length).toBeGreaterThan(0);
    expect(simples.getByText(/Serv\. 6\.00% · Goods 4\.00%/)).toBeTruthy();
    expect(simples.getByText(`* ${t.taxes.annualized}`)).toBeTruthy();
    fireEvent.change(simples.getByLabelText(t.taxes.serviceAnnex), { target: { value: "V" } });
    await waitFor(() => expect(mocks.revenue).toHaveBeenLastCalledWith(expect.objectContaining({ companyId: "c1", serviceAnnex: "V", productAnnex: "I" }), expect.anything()));
  });
});
