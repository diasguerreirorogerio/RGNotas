// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EfiCard } from "@/components/admin/efi-card";
import { ApiError } from "@/lib/api";
import type { PlatformPaymentSettings } from "@/lib/platform-admin";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ save: vi.fn(), check: vi.fn(), provision: vi.fn(), get: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { savePaymentSettings: mocks.save, checkEfi: mocks.check, provisionEfi: mocks.provision, paymentSettings: mocks.get },
}));

const t = messages.PaymentSettings.efi;

function settings(efi: Partial<PlatformPaymentSettings["efi"]> = {}, pixProvider: "woovi" | "efi" = "woovi"): PlatformPaymentSettings {
  return {
    efi: { enabled: false, ready: false, sandbox: true, clientId: { saved: false, last4: null }, clientSecret: { saved: false }, certificate: { saved: false }, pixKey: null, webhookToken: { saved: false }, ...efi },
    pixProvider,
  } as PlatformPaymentSettings;
}

function setup(initial = settings()) {
  const onSettings = vi.fn();
  render(<NextIntlClientProvider locale="en" messages={messages}><EfiCard settings={initial} onSettings={onSettings} /></NextIntlClientProvider>);
  return { onSettings };
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Admin → Cobrança → Efí", () => {
  it("sends the credentials, the .p12 in base64 and the provider, then clears the secrets", async () => {
    const saved = settings({ enabled: true, ready: true, clientId: { saved: true, last4: "9xyz" }, clientSecret: { saved: true }, certificate: { saved: true }, pixKey: "chave@rg.com" }, "efi");
    mocks.save.mockResolvedValue(saved);
    const { onSettings } = setup();
    fireEvent.click(screen.getByRole("switch", { name: t.enabled }));
    fireEvent.change(screen.getByLabelText(t.clientId), { target: { value: " Client_Id_9xyz " } });
    fireEvent.change(screen.getByLabelText(t.clientSecret), { target: { value: "Client_Secret_1" } });
    const file = new File([new Uint8Array([1, 2, 3])], "app.p12", { type: "application/x-pkcs12" });
    fireEvent.change(screen.getByLabelText(t.certificate), { target: { files: [file] } });
    await screen.findByText("app.p12");
    fireEvent.change(screen.getByLabelText(t.pixKey), { target: { value: "chave@rg.com" } });
    fireEvent.click(screen.getByLabelText(t.providerEfi));
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await screen.findByText(t.saved);
    expect(mocks.save).toHaveBeenCalledWith({
      efiEnabled: true, efiSandbox: true, efiPixKey: "chave@rg.com", pixProvider: "efi",
      efiClientId: "Client_Id_9xyz", efiClientSecret: "Client_Secret_1", efiCertificate: "AQID",
    });
    expect(onSettings).toHaveBeenCalledWith(saved);
    expect((screen.getByLabelText(t.clientSecret) as HTMLInputElement).value).toBe("");
  });

  it("keeps saved secrets when their fields stay empty and says what is missing", async () => {
    mocks.save.mockResolvedValue(settings({ enabled: true, ready: false }));
    setup(settings({ clientId: { saved: true, last4: "abcd" } }));
    expect(screen.getByText(t.savedEndsWith.replace("{last4}", "abcd"))).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: t.enabled }));
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await screen.findByText(t.savedIncomplete);
    const body = mocks.save.mock.calls[0][0];
    expect(body).not.toHaveProperty("efiClientId");
    expect(body).not.toHaveProperty("efiClientSecret");
    expect(body).not.toHaveProperty("efiCertificate");
  });

  it("shows why Efí refused the credentials", async () => {
    mocks.save.mockRejectedValue(new ApiError(400, "x", "EFI_CREDENTIALS_INVALID"));
    setup();
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    expect(await screen.findByText(messages.ApiErrors.efi_credentials_invalid)).toBeTruthy();
  });

  it("registers the payment notice and reports it", async () => {
    mocks.provision.mockResolvedValue({ url: "https://api/v1/webhooks/efi-pix", tokenSaved: true, registered: true, registeredElsewhere: false, ready: true });
    mocks.get.mockResolvedValue(settings({ webhookToken: { saved: true } }));
    const { onSettings } = setup();
    fireEvent.click(screen.getByRole("button", { name: t.provision }));
    expect(await screen.findByText(t.webhookReady)).toBeTruthy();
    await waitFor(() => expect(onSettings).toHaveBeenCalled());
    mocks.check.mockResolvedValue({ url: "https://api/v1/webhooks/efi-pix", tokenSaved: true, registered: false, registeredElsewhere: true, ready: false });
    fireEvent.click(screen.getByRole("button", { name: t.check }));
    expect(await screen.findByText(t.webhookElsewhere)).toBeTruthy();
  });
});
