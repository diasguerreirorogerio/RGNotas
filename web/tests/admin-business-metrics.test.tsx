// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BusinessMetrics } from "@/components/admin/business-metrics";
import { CLOUD_DEFAULT_CONFIG } from "@/lib/deployment-config";
import { DeploymentConfigProvider } from "@/lib/deployment-config-context";
import { formatBrl, type PlatformBusinessMetrics } from "@/lib/platform-admin";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ metrics: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { businessMetrics: mocks.metrics },
}));

const t = messages.Admin.business;
const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}`, signups: i, revenueCents: i * 1000, liveInvoices: i * 2 }));
const sample: PlatformBusinessMetrics = {
  subscriptions: { mrrCents: 24800, paying: 3, averageTicketCents: 8267, lapsedThisMonth: 1, cancellingAtPeriodEnd: 2 },
  funnel: { days: 90, signups: 40, withCompany: 20, withCertificate: 10, withInvoice: 8, paid: 4 },
  coupons: { days: 30, redemptions: 2, discountCents: 1500, top: [{ code: "WELCOME", redemptions: 2, discountCents: 1500 }] },
  months,
};

function setup(billingEnabled = true) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DeploymentConfigProvider config={{ ...CLOUD_DEFAULT_CONFIG, billingEnabled }}><BusinessMetrics /></DeploymentConfigProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => { mocks.metrics.mockReset(); mocks.metrics.mockResolvedValue(sample); });
afterEach(cleanup);

describe("business metrics", () => {
  it("shows MRR, paying customers, average ticket and cancellations", async () => {
    setup();
    const block = within(await screen.findByRole("region", { name: t.subscriptions }));
    expect(block.getByText(formatBrl(24800, "en"))).toBeTruthy();
    expect(block.getByText("3")).toBeTruthy();
    expect(block.getByText(formatBrl(8267, "en"))).toBeTruthy();
    expect(block.getByText(t.lapsed)).toBeTruthy();
    expect(block.getByText(t.cancelling)).toBeTruthy();
  });

  it("shows each funnel step with its share of the signups", async () => {
    setup();
    const funnel = within(await screen.findByRole("region", { name: t.funnel.replace("{days}", "90") }));
    const steps = funnel.getAllByRole("listitem").map((li) => li.textContent);
    expect(steps).toHaveLength(5);
    expect(steps[0]).toContain(t.steps.signups);
    expect(steps[1]).toContain("20 (50%)");
    expect(steps[4]).toContain(t.steps.paid);
    expect(steps[4]).toContain("4 (10%)");
  });

  it("lists the most used coupons", async () => {
    setup();
    const coupons = within(await screen.findByRole("region", { name: t.coupons.replace("{days}", "30") }));
    expect(coupons.getByRole("cell", { name: "WELCOME" })).toBeTruthy();
  });

  it("switches the chart series, with an accessible table of the values", async () => {
    setup();
    const chart = within(await screen.findByRole("region", { name: t.months }));
    expect(chart.getByRole("button", { name: t.series.revenueCents }).getAttribute("aria-pressed")).toBe("true");
    expect(chart.getByRole("table").textContent).toContain(formatBrl(11000, "en"));
    fireEvent.click(chart.getByRole("button", { name: t.series.liveInvoices }));
    expect(chart.getByRole("table").textContent).toContain("22");
    expect(chart.getByRole("table").textContent).not.toContain(formatBrl(11000, "en"));
  });

  it("with billing off shows only the funnel without the paid step and a chart without revenue", async () => {
    setup(false);
    const funnel = within(await screen.findByRole("region", { name: t.funnel.replace("{days}", "90") }));
    expect(funnel.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.queryByRole("region", { name: t.subscriptions })).toBeNull();
    expect(screen.queryByRole("region", { name: t.coupons.replace("{days}", "30") })).toBeNull();
    expect(screen.queryByRole("button", { name: t.series.revenueCents })).toBeNull();
    expect(screen.getByRole("button", { name: t.series.signups }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the error when it cannot load", async () => {
    mocks.metrics.mockRejectedValue(new Error("boom"));
    setup();
    expect((await screen.findByRole("alert")).textContent).toBe(messages.Admin.common.loadFailed);
  });
});
