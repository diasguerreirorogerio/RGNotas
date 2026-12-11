// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminBillingPage from "@/app/(dashboard)/app/admin/billing/page";
import { ApiError } from "@/lib/api";
import type { PlatformPaymentSettings } from "@/lib/platform-admin";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ reload: vi.fn(), setMode: vi.fn(), get: vi.fn(), save: vi.fn(), check: vi.fn(), provision: vi.fn(), wooviCheck: vi.fn(), wooviProvision: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { billingHealth: vi.fn(async () => new Promise(() => {})), pixKeyPayments: vi.fn(async () => new Promise(() => {})), paymentSettings: mocks.get, setDeploymentMode: mocks.setMode, savePaymentSettings: mocks.save, checkStripe: mocks.check, provisionStripe: mocks.provision, checkWoovi: mocks.wooviCheck, provisionWoovi: mocks.wooviProvision },
}));

vi.mock("@/lib/reload-page", () => ({ reloadPage: mocks.reload }));

const t = messages.PaymentSettings;

function settings(over: Partial<PlatformPaymentSettings> = {}): PlatformPaymentSettings {
  return {
    deploymentMode: "cloud",
    deploymentModeSaved: null,
    deploymentModeEnv: "cloud",
    deploymentModeRestarting: false,
    deploymentModeBlocked: null,
    stripe: { enabled: false, enabledSource: "env", secretKey: { source: "none", last4: null, live: false }, webhookSecret: { source: "none" }, portalConfigurationId: null, webhookEndpointId: null },
    woovi: { enabled: false, enabledSource: "env", appId: { source: "none", last4: null }, webhookToken: { source: "none" } },
    pixKey: { enabled: false, ready: false, key: null, name: null, city: null },
    efi: { enabled: false, ready: false, sandbox: true, clientId: { saved: false, last4: null }, clientSecret: { saved: false }, certificate: { saved: false }, pixKey: null, webhookToken: { saved: false } },
    pixProvider: "woovi",
    renewalNotices: { enabled: true, days: [7, 1], graceDays: 7 },
    checkoutDisplayName: "RGNotas",
    updatedAt: null, updatedByEmail: null,
    webhookUrls: { stripe: "https://api.test/v1/webhooks/stripe", woovi: "https://api.test/v1/webhooks/woovi" },
    ...over,
  };
}
const withKey = () => settings({ stripe: { ...settings().stripe, enabled: true, secretKey: { source: "panel", last4: "ABCD", live: true } } });

function setup() {
  return render(<NextIntlClientProvider locale="en" messages={messages}><AdminBillingPage /></NextIntlClientProvider>);
}

beforeEach(() => { mocks.get.mockResolvedValue(settings()); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Admin billing settings page", () => {
  it("shows where each key comes from, and blocks the Stripe setup without a key", async () => {
    setup();
    await screen.findByText(t.stripe.title);
    expect(screen.getAllByText(t.source.none).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: t.stripe.provision }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("https://api.test/v1/webhooks/stripe")).toBeTruthy();
  });

  it("saves the Stripe key and the toggle, sending only what changed", async () => {
    mocks.save.mockResolvedValue(withKey());
    setup();
    await screen.findByText(t.stripe.title);
    fireEvent.click(screen.getByRole("switch", { name: t.stripe.enabled }));
    fireEvent.change(screen.getByLabelText(t.stripe.key), { target: { value: " sk_live_ABCD " } });
    fireEvent.click(screen.getAllByRole("button", { name: t.save })[0]);
    await screen.findByText(t.savedStripe);
    expect(mocks.save).toHaveBeenCalledWith({ stripeEnabled: true, stripeSecretKey: "sk_live_ABCD" });
    expect((screen.getByLabelText(t.stripe.key) as HTMLInputElement).value).toBe("");
    expect(screen.getByText(`${t.source.panel}, ends with ABCD`)).toBeTruthy();
  });

  it("shows the translated error when Stripe rejects the key", async () => {
    mocks.save.mockRejectedValue(new ApiError(400, "bad", "STRIPE_KEY_INVALID"));
    setup();
    await screen.findByText(t.stripe.title);
    fireEvent.change(screen.getByLabelText(t.stripe.key), { target: { value: "sk_test_bad" } });
    fireEvent.click(screen.getAllByRole("button", { name: t.save })[0]);
    expect(await screen.findByText(messages.ApiErrors.stripe_key_invalid)).toBeTruthy();
  });

  it("prepares Stripe and lists what is ready", async () => {
    mocks.get.mockResolvedValue(withKey());
    mocks.provision.mockResolvedValue({
      account: { id: "acct_1", name: "Loja", live: true },
      plans: [{ slug: "solo", name: "Solo", amountCents: 5990, ready: true }],
      portalReady: true,
      webhook: { url: "https://api.test/v1/webhooks/stripe", ready: true, status: "enabled" },
    });
    setup();
    await screen.findByText(t.stripe.title);
    fireEvent.click(screen.getByRole("button", { name: t.stripe.provision }));
    expect(await screen.findByText(t.stripe.allReady)).toBeTruthy();
    expect(screen.getByText(t.provisioned)).toBeTruthy();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  });

  it("generates a Woovi token and saves it with the App ID", async () => {
    mocks.save.mockResolvedValue(settings());
    setup();
    await screen.findByText(t.woovi.title);
    fireEvent.click(screen.getByRole("switch", { name: t.woovi.enabled }));
    fireEvent.change(screen.getByLabelText(t.woovi.appId), { target: { value: "app-id-1" } });
    fireEvent.click(screen.getByRole("button", { name: t.woovi.generate }));
    const token = (screen.getByLabelText(t.woovi.token) as HTMLInputElement).value;
    expect(token).toHaveLength(32);
    fireEvent.click(screen.getAllByRole("button", { name: t.save })[1]);
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ wooviEnabled: true, wooviAppId: "app-id-1", wooviWebhookToken: token }));
  });

  it("registers the Woovi webhooks and lists each event", async () => {
    const withAppId = settings({ woovi: { ...settings().woovi, appId: { source: "panel", last4: "1234" } } });
    mocks.get.mockResolvedValue(withAppId);
    mocks.wooviProvision.mockResolvedValue({
      url: "https://api.test/v1/webhooks/woovi", tokenSaved: true, ready: false,
      events: [
        { event: "OPENPIX:CHARGE_COMPLETED", registered: true, active: true },
        { event: "OPENPIX:SUBSCRIPTION_CANCELLED", registered: false, active: false, error: "Woovi: evento inválido" },
      ],
    });
    setup();
    await screen.findByText(t.woovi.title);
    fireEvent.click(screen.getByRole("button", { name: t.woovi.provision }));
    expect(await screen.findByText(t.woovi.partial)).toBeTruthy();
    expect(screen.getByText(t.woovi.events.chargeCompleted)).toBeTruthy();
    expect(screen.getByText(`${t.woovi.events.subscriptionCancelled} (Woovi: evento inválido)`)).toBeTruthy();
    expect(screen.getByText(t.woovi.notReady)).toBeTruthy();
  });

  it("blocks the Woovi setup without an App ID", async () => {
    setup();
    await screen.findByText(t.woovi.title);
    expect(screen.getByRole("button", { name: t.woovi.provision }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(t.woovi.needAppId)).toBeTruthy();
  });

  it("warns when the server runs without billing", async () => {
    mocks.get.mockResolvedValue(settings({ deploymentMode: "self_hosted" }));
    setup();
    expect(await screen.findByText(t.selfHosted)).toBeTruthy();
  });

  it("switches a self-hosted instance to cloud after confirming, and waits until the API is back in cloud", async () => {
    const selfHosted = settings({ deploymentMode: "self_hosted", deploymentModeEnv: "self_hosted" });
    mocks.get.mockResolvedValueOnce(selfHosted);
    mocks.setMode.mockResolvedValue({ ...selfHosted, deploymentModeSaved: "cloud", deploymentModeRestarting: true });
    setup();
    await screen.findByText(t.mode.title);
    expect(screen.getByText(t.mode.nowSelfHosted)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.mode.switchToCloud }));
    expect(screen.getByText(t.mode.consequences.cloud1)).toBeTruthy();
    expect(mocks.setMode).not.toHaveBeenCalled();
    // The API is restarting: the first poll fails, the next answers in cloud.
    mocks.get.mockRejectedValueOnce(new ApiError(502, "Bad gateway")).mockResolvedValue(settings({ deploymentModeSaved: "cloud", deploymentModeEnv: "self_hosted" }));
    fireEvent.click(screen.getByRole("button", { name: t.mode.confirmCloud }));
    await screen.findByText(t.mode.restarting);
    expect(mocks.setMode).toHaveBeenCalledWith("cloud");
    await screen.findByText(t.mode.doneCloud, undefined, { timeout: 10_000 });
    expect(screen.getByText(t.mode.nowCloud)).toBeTruthy();
    expect(screen.getByText(t.mode.sourcePanel)).toBeTruthy();
    // Menus and pages follow the mode read at page load: the page reloads to show plans and coupons.
    await waitFor(() => expect(mocks.reload).toHaveBeenCalledTimes(1), { timeout: 5_000 });
  }, 20_000);

  it("names the .env keys when the server refuses a mode it cannot start", async () => {
    mocks.get.mockResolvedValue(settings({ deploymentMode: "self_hosted", deploymentModeEnv: "self_hosted" }));
    mocks.setMode.mockRejectedValue(new ApiError(422, "cannot start", "DEPLOYMENT_MODE_CONFIG_INVALID", undefined, [
      { field: "STRIPE_SECRET_KEY", code: "DEPLOYMENT_MODE_CONFIG_INVALID", message: "missing" },
      { field: "STRIPE_PLATFORM_WEBHOOK_SECRET", code: "DEPLOYMENT_MODE_CONFIG_INVALID", message: "missing" },
    ]));
    setup();
    await screen.findByText(t.mode.title);
    fireEvent.click(screen.getByRole("button", { name: t.mode.switchToCloud }));
    fireEvent.click(screen.getByRole("button", { name: t.mode.confirmCloud }));
    const alert = await screen.findByText(/STRIPE_SECRET_KEY, STRIPE_PLATFORM_WEBHOOK_SECRET/);
    expect(alert.textContent).toContain("PAYMENT_ALLOWED_PROVIDERS");
    expect(screen.queryByText(t.mode.restarting)).toBeNull();
  });

  it("warns when the saved mode could not start and the server kept the .env mode", async () => {
    mocks.get.mockResolvedValue(settings({ deploymentMode: "self_hosted", deploymentModeEnv: "self_hosted", deploymentModeSaved: "cloud", deploymentModeBlocked: { mode: "cloud", missing: ["STRIPE_SECRET_KEY"] } }));
    setup();
    await screen.findByText(t.mode.title);
    expect(screen.getByText(/STRIPE_SECRET_KEY/).textContent).toContain(t.mode.cloud);
    expect(screen.queryByText(t.mode.restarting)).toBeNull();
  });
});
