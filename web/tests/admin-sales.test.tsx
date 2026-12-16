// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminSalesPage from "@/app/(dashboard)/app/admin/sales/page";
import { salesCsv } from "@/lib/sales-csv";
import messages from "@/messages/pt.json";

const mocks = vi.hoisted(() => ({ sales: vi.fn(), payments: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => {
  const actual = await original<typeof import("@/lib/platform-admin")>();
  return { ...actual, platformAdmin: { ...actual.platformAdmin, sales: mocks.sales, salesPayments: mocks.payments } };
});

const report = {
  from: "2026-12-01",
  to: "2026-12-03",
  group: "day",
  totals: { count: 3, amountCents: 51000, discountCents: 4900, reversedCount: 1, reversedCents: 4900, accounts: 2 },
  series: [
    { period: "2026-12-01", count: 1, amountCents: 4900 },
    { period: "2026-12-02", count: 2, amountCents: 46100 },
    { period: "2026-12-03", count: 0, amountCents: 0 },
  ],
  byPlan: [
    { kind: "plan", planSlug: "solo", planName: "Solo", cycle: "annual", count: 1, units: 0, amountCents: 44100 },
    { kind: "avulso", planSlug: null, planName: null, cycle: null, count: 1, units: 10, amountCents: 2000 },
  ],
  byProvider: [
    { provider: "woovi", count: 1, amountCents: 44100 },
    { provider: "efi", count: 2, amountCents: 6900 },
  ],
  byCoupon: [{ code: "BEMVINDO", count: 1, amountCents: 44100, discountCents: 4900 }],
};

const renderPage = () => render(<NextIntlClientProvider locale="pt" messages={messages}><AdminSalesPage /></NextIntlClientProvider>);

beforeEach(() => { vi.clearAllMocks(); mocks.sales.mockResolvedValue(report); });
afterEach(cleanup);

describe("Admin → Vendas", () => {
  it("shows the totals and the breakdown by plan, payment method and coupon", async () => {
    renderPage();
    await screen.findByText("Por forma de pagamento");
    expect(screen.getByText("Solo · anual")).toBeTruthy();
    expect(screen.getByText("Notas avulsas (10)")).toBeTruthy();
    expect(screen.getByText("Pix (Woovi)")).toBeTruthy();
    expect(screen.getByText("Pix (Efí)")).toBeTruthy();
    expect(screen.getByText("BEMVINDO")).toBeTruthy();
    expect(screen.getByText(/2 contas pagaram no período/)).toBeTruthy();
    expect(screen.getByText(/1 venda devolvida ou contestada/)).toBeTruthy();
    expect(screen.getByTestId("sales-chart")).toBeTruthy();
    expect(mocks.sales).toHaveBeenCalledWith(expect.objectContaining({ from: expect.any(String), to: expect.any(String) }), expect.anything());
  });

  it("asks again when the period changes", async () => {
    renderPage();
    await screen.findByText("Por plano");
    fireEvent.click(screen.getByRole("button", { name: "Este ano" }));
    await waitFor(() => expect(mocks.sales).toHaveBeenCalledTimes(2));
    expect(mocks.sales.mock.calls[1]?.[0]).toMatchObject({ from: expect.stringMatching(/-01-01$/) });
  });
});

describe("salesCsv", () => {
  it("writes one line per sale, in reais with a comma, and keeps formulas as text", () => {
    const csv = salesCsv([
      { id: "p1", tenantId: "t1", email: "=cmd@x.com", kind: "plan", planSlug: "solo", cycle: "annual", units: null, provider: "woovi", status: "paid", amountCents: 44100, discountCents: 4900, coupon: "BEMVINDO", paidAt: "2026-12-02T15:00:00.000Z" },
    ]);
    const [header, line] = csv.replace("﻿", "").trim().split("\r\n");
    expect(header).toBe("pago_em;email;tipo;plano;ciclo;notas;forma;situacao;valor;desconto;cupom;conta;pagamento");
    expect(line).toBe("2026-12-02T15:00:00.000Z;'=cmd@x.com;plan;solo;annual;;woovi;paid;441,00;49,00;BEMVINDO;t1;p1");
  });
});
