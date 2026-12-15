// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanPaidBanner, recentPlanPayment } from "@/components/dashboard/plan-paid-banner";
import type { PaymentRecord } from "@/lib/types";
import messages from "@/messages/pt.json";

const mocks = vi.hoisted(() => ({ payments: vi.fn() }));
vi.mock("@/lib/api", async (original) => {
  const actual = await original<typeof import("@/lib/api")>();
  return { ...actual, billing: { ...actual.billing, payments: mocks.payments } };
});
vi.mock("@/components/pricing/plans-context", () => ({ usePlans: () => [{ slug: "teste-pix", name: "Teste Pix" }] }));

const HOUR = 60 * 60 * 1000;
const pay = (over: Partial<PaymentRecord> = {}): PaymentRecord => ({
  id: "p1", kind: "plan", planSlug: "teste-pix", cycle: "annual", units: null, amountCents: 1, provider: "efi",
  paidAt: new Date(Date.now() - HOUR).toISOString(), ...over,
});

beforeEach(() => { localStorage.clear(); mocks.payments.mockReset(); });
afterEach(cleanup);
const renderBanner = () => render(<NextIntlClientProvider locale="pt" messages={messages}><PlanPaidBanner environment="t" /></NextIntlClientProvider>);

describe("recentPlanPayment", () => {
  it("picks the newest plan payment of the last 3 days and ignores extra invoices", () => {
    const now = Date.now();
    const old = pay({ id: "old", paidAt: new Date(now - 4 * 24 * HOUR).toISOString() });
    const avulso = pay({ id: "av", kind: "avulso", planSlug: null, paidAt: new Date(now - 60_000).toISOString() });
    const newer = pay({ id: "new", paidAt: new Date(now - 2 * HOUR).toISOString() });
    expect(recentPlanPayment([old, avulso, pay(), newer], now)?.id).toBe("p1");
    expect(recentPlanPayment([old, avulso], now)).toBeNull();
  });
});

describe("PlanPaidBanner", () => {
  it("confirms the plan, the amount and the receipt, with a link to billing", async () => {
    mocks.payments.mockResolvedValue([pay()]);
    renderBanner();
    expect(await screen.findByText("Pagamento do plano Teste Pix confirmado.")).toBeTruthy();
    expect(screen.getByTestId("plan-paid-banner").textContent).toMatch(/Recebemos R\$ 0,01 em .* O recibo foi enviado por e-mail/);
    expect(screen.getByRole("link", { name: "Ver cobrança" }).getAttribute("href")).toBe("/app/billing");
  });

  it("does not promise our receipt for a card renewal", async () => {
    mocks.payments.mockResolvedValue([pay({ provider: "stripe", amountCents: 4900, cycle: "monthly" })]);
    renderBanner();
    const banner = await screen.findByTestId("plan-paid-banner");
    expect(banner.textContent).toMatch(/Recebemos R\$ 49,00 em .* no cartão/);
    expect(banner.textContent).not.toContain("recibo");
  });

  it("stays silent without a recent plan payment or when the history fails", async () => {
    mocks.payments.mockResolvedValue([pay({ paidAt: new Date(Date.now() - 5 * 24 * HOUR).toISOString() })]);
    const { container } = renderBanner();
    await vi.waitFor(() => expect(mocks.payments).toHaveBeenCalled());
    expect(container.textContent).toBe("");
    cleanup();
    mocks.payments.mockRejectedValue(new Error("down"));
    const again = renderBanner();
    await vi.waitFor(() => expect(mocks.payments).toHaveBeenCalledTimes(2));
    expect(again.container.textContent).toBe("");
  });

  it("once closed, it does not come back for the same payment", async () => {
    mocks.payments.mockResolvedValue([pay()]);
    const { container } = renderBanner();
    fireEvent.click(await screen.findByRole("button", { name: "Fechar aviso" }));
    expect(container.textContent).toBe("");
    cleanup();
    renderBanner();
    await vi.waitFor(() => expect(mocks.payments).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("plan-paid-banner")).toBeNull();
  });
});
