// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PixKeyCard } from "@/components/admin/pix-key-card";
import { ApiError } from "@/lib/api";
import type { PlatformPaymentSettings, PlatformPixKeyPayment } from "@/lib/platform-admin";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ list: vi.fn(), save: vi.fn(), confirm: vi.fn(), reject: vi.fn(), review: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { pixKeyPayments: mocks.list, savePaymentSettings: mocks.save, confirmPixKey: mocks.confirm, rejectPixKey: mocks.reject, reviewStatement: mocks.review },
}));

const t = messages.PaymentSettings.pixKey;

function settings(pixKey: Partial<PlatformPaymentSettings["pixKey"]> = {}): PlatformPaymentSettings {
  return {
    deploymentMode: "cloud",
    stripe: { enabled: false, enabledSource: "env", secretKey: { source: "none", last4: null, live: false }, webhookSecret: { source: "none" }, portalConfigurationId: null, webhookEndpointId: null },
    woovi: { enabled: false, enabledSource: "env", appId: { source: "none", last4: null }, webhookToken: { source: "none" } },
    pixKey: { enabled: false, ready: false, key: null, name: null, city: null, ...pixKey },
    renewalNotices: { enabled: true, days: [7, 1], graceDays: 7 },
    checkoutDisplayName: "X",
    updatedAt: null, updatedByEmail: null,
    webhookUrls: { stripe: null, woovi: null },
  };
}
const payment = (over: Partial<PlatformPixKeyPayment> = {}): PlatformPixKeyPayment => ({
  id: "p-1", tenantId: "t-1", userId: "u-1", email: "ana@a.test", kind: "avulso", planSlug: null, cycle: null, units: 10,
  amountCents: 989, txid: "ABC123", status: "pending", createdAt: "2026-12-02T15:00:00Z", expiresAt: null, paidAt: null, ...over,
});

function setup(initial = settings()) {
  const onSettings = vi.fn();
  render(<NextIntlClientProvider locale="en" messages={messages}><PixKeyCard settings={initial} onSettings={onSettings} /></NextIntlClientProvider>);
  return { onSettings };
}

beforeEach(() => { mocks.list.mockResolvedValue([payment()]); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Pix to the admin's key", () => {
  it("saves the key, name and city", async () => {
    const saved = settings({ enabled: true, ready: true, key: "12345678000195", name: "Ana", city: "Goiania" });
    mocks.save.mockResolvedValue(saved);
    const { onSettings } = setup();
    fireEvent.click(screen.getByRole("switch", { name: t.enabled }));
    fireEvent.change(screen.getByLabelText(t.key), { target: { value: " 12.345.678/0001-95 " } });
    fireEvent.change(screen.getByLabelText(t.name), { target: { value: "Ana" } });
    fireEvent.change(screen.getByLabelText(t.city), { target: { value: "Goiânia" } });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await screen.findByText(t.saved);
    expect(mocks.save).toHaveBeenCalledWith({ pixKeyEnabled: true, pixKey: "12.345.678/0001-95", pixKeyName: "Ana", pixKeyCity: "Goiânia" });
    expect(onSettings).toHaveBeenCalledWith(saved);
    expect((screen.getByLabelText(t.key) as HTMLInputElement).value).toBe("12345678000195");
  });

  it("shows the API reason when the key is invalid", async () => {
    mocks.save.mockRejectedValue(new ApiError(400, "bad", "PIX_KEY_INVALID"));
    setup();
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    expect(await screen.findByText(messages.ApiErrors.pix_key_invalid)).toBeTruthy();
  });

  it("confirms a waiting payment only after a second click", async () => {
    mocks.confirm.mockResolvedValue({ id: "p-1", status: "paid" });
    setup();
    const row = await screen.findByTestId("pix-key-waiting");
    expect(within(row).getByText("ana@a.test")).toBeTruthy();
    fireEvent.click(within(row).getByRole("button", { name: t.confirm }));
    expect(mocks.confirm).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole("button", { name: /I received/ }));
    await screen.findByText(t.confirmed);
    expect(mocks.confirm).toHaveBeenCalledWith("p-1", undefined);
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  });

  it("refuses a payment", async () => {
    mocks.reject.mockResolvedValue({ id: "p-1", status: "cancelled" });
    setup();
    const row = await screen.findByTestId("pix-key-waiting");
    fireEvent.click(within(row).getByRole("button", { name: t.reject }));
    fireEvent.click(within(row).getByRole("button", { name: t.rejectSure }));
    await screen.findByText(t.rejected);
    expect(mocks.reject).toHaveBeenCalledWith("p-1");
  });

  it("reads a statement and confirms the recognized payments with their entry", async () => {
    mocks.review.mockResolvedValue({
      credits: 3,
      matches: [
        { paymentId: "p-1", status: "matched", byTxid: false, credit: { ref: "fit-1", date: "2026-12-03", amountCents: 989, description: "Pix recebido" } },
        { paymentId: "p-2", status: "ambiguous", credits: [] },
      ],
    });
    mocks.confirm.mockResolvedValue({ id: "p-1", status: "paid" });
    setup();
    await screen.findByTestId("pix-key-waiting");
    const file = new File(["Data,Valor\n03/12/2026,9.89\n"], "extrato.csv", { type: "text/csv" });
    fireEvent.change(screen.getByTestId("statement-input"), { target: { files: [file] } });
    const review = await screen.findByTestId("statement-review");
    expect(mocks.review).toHaveBeenCalledWith("Data,Valor\n03/12/2026,9.89\n");
    expect(within(review).getByText("Pix recebido")).toBeTruthy();
    expect(within(review).getByText(t.ambiguousHint)).toBeTruthy();
    fireEvent.click(within(review).getByRole("button", { name: "Confirm 1 recognized" }));
    await screen.findByText("1 payment confirmed.");
    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    expect(mocks.confirm).toHaveBeenCalledWith("p-1", "fit-1");
  });
});
