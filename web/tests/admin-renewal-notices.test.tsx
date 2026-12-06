// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RenewalNoticesCard } from "@/components/admin/renewal-notices-card";
import type { PlatformPaymentSettings } from "@/lib/platform-admin";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { savePaymentSettings: mocks.save },
}));

const t = messages.PaymentSettings.renewalNotices;

function settings(renewalNotices: Partial<PlatformPaymentSettings["renewalNotices"]> = {}): PlatformPaymentSettings {
  return {
    deploymentMode: "cloud",
    stripe: { enabled: false, enabledSource: "env", secretKey: { source: "none", last4: null, live: false }, webhookSecret: { source: "none" }, portalConfigurationId: null, webhookEndpointId: null },
    woovi: { enabled: false, enabledSource: "env", appId: { source: "none", last4: null }, webhookToken: { source: "none" } },
    pixKey: { enabled: false, ready: false, key: null, name: null, city: null },
    renewalNotices: { enabled: true, days: [7, 1], graceDays: 7, suspendDays: 15, ...renewalNotices },
    checkoutDisplayName: "X",
    updatedAt: null, updatedByEmail: null,
    webhookUrls: { stripe: null, woovi: null },
  };
}

function setup(initial = settings()) {
  const onSettings = vi.fn();
  render(<NextIntlClientProvider locale="en" messages={messages}><RenewalNoticesCard settings={initial} onSettings={onSettings} /></NextIntlClientProvider>);
  return { onSettings };
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Renewal invoices settings", () => {
  it("shows the saved days and grace, and saves new ones", async () => {
    const saved = settings({ days: [10, 3], graceDays: 3, suspendDays: 30 });
    mocks.save.mockResolvedValue(saved);
    const { onSettings } = setup();
    expect((screen.getByLabelText(t.days) as HTMLInputElement).value).toBe("7, 1");
    expect((screen.getByLabelText(t.grace) as HTMLInputElement).value).toBe("7");
    expect((screen.getByLabelText(t.suspend) as HTMLInputElement).value).toBe("15");
    fireEvent.change(screen.getByLabelText(t.days), { target: { value: "3,10" } });
    fireEvent.change(screen.getByLabelText(t.suspend), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText(t.grace), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await screen.findByText(t.saved);
    expect(mocks.save).toHaveBeenCalledWith({ renewalNoticesEnabled: true, renewalNoticeDays: "3,10", paymentGraceDays: 3, nonpaymentSuspendDays: 30 });
    expect(onSettings).toHaveBeenCalledWith(saved);
    expect((screen.getByLabelText(t.days) as HTMLInputElement).value).toBe("10, 3");
  });

  it("refuses a grace over 30 days or days that are not numbers, without calling the API", () => {
    setup();
    fireEvent.change(screen.getByLabelText(t.grace), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    expect(screen.getByRole("alert").textContent).toBe(t.graceInvalid);
    fireEvent.change(screen.getByLabelText(t.grace), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(t.days), { target: { value: "sete" } });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    expect(screen.getByRole("alert").textContent).toBe(t.daysInvalid);
    fireEvent.change(screen.getByLabelText(t.days), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText(t.suspend), { target: { value: "91" } });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    expect(screen.getByRole("alert").textContent).toBe(t.suspendInvalid);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("can be switched off", async () => {
    mocks.save.mockResolvedValue(settings({ enabled: false }));
    setup();
    fireEvent.click(screen.getByRole("switch", { name: t.enabled }));
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await screen.findByText(t.saved);
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ renewalNoticesEnabled: false }));
  });
});
