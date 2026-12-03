// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BillingHealthCard } from "@/components/admin/billing-health-card";
import type { PlatformBillingHealth } from "@/lib/platform-admin";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ health: vi.fn(), extend: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { billingHealth: mocks.health, extendPlan: mocks.extend },
}));

const t = messages.PaymentSettings.health;
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function health(over: Partial<PlatformBillingHealth> = {}): PlatformBillingHealth {
  return {
    stripe: { lastEventAt: null, events24h: 0 },
    woovi: { lastPaidAt: new Date().toISOString(), paid24h: 3, stuckCharges: [] },
    pastDueSubscriptions: 0,
    endingGrants: [],
    ...over,
  };
}
const setup = (props = { stripeEnabled: true, wooviEnabled: true }) =>
  render(<NextIntlClientProvider locale="en" messages={messages}><BillingHealthCard {...props} /></NextIntlClientProvider>);

describe("Billing health card", () => {
  it("flags a provider that is on but sent no notice", async () => {
    mocks.health.mockResolvedValue(health());
    setup();
    expect(await screen.findByText(t.noNotice)).toBeTruthy();
    expect(screen.getByText("No notices for over 7 days")).toBeTruthy();
    expect(screen.getByText("3 in the last 24 h")).toBeTruthy();
    expect(screen.getByText(t.noGrants)).toBeTruthy();
  });

  it("lists stuck Pix charges and the arrears count", async () => {
    mocks.health.mockResolvedValue(health({
      pastDueSubscriptions: 2,
      woovi: { lastPaidAt: null, paid24h: 0, stuckCharges: [{ tenantId: "t1", userId: "u1", email: "a@x.test", amountCents: 2500, expiresAt: new Date().toISOString() }] },
    }));
    setup();
    expect(await screen.findByText(t.stuckTitle)).toBeTruthy();
    expect(screen.getByRole("link", { name: "a@x.test" }).getAttribute("href")).toBe("/app/admin/users/u1");
    expect(screen.getByText("2 subscriptions")).toBeTruthy();
  });

  it("extends a given plan by 30 days after a confirmation", async () => {
    mocks.health.mockResolvedValue(health({
      endingGrants: [{ tenantId: "t1", userId: "u1", email: "dono@x.test", plan: "empresa", until: "2026-12-06T12:00:00.000Z", ended: false }],
    }));
    mocks.extend.mockResolvedValue({ tenantId: "t1", plan: "empresa", until: "2027-01-05T12:00:00.000Z", complimentary: true });
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Extend 30 days" }));
    expect(mocks.extend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm: +30 days" }));
    await waitFor(() => expect(mocks.extend).toHaveBeenCalledWith("t1", { days: 30, reason: "Extended 30 days from the Billing page" }));
    expect(await screen.findByText(/Plan extended until/)).toBeTruthy();
    expect(mocks.health).toHaveBeenCalledTimes(2);
  });
});
