// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PixAccountCard } from "@/components/settings/pix-account-card";
import { ApiError } from "@/lib/api";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ get: vi.fn(), connect: vi.fn(), connectEfi: vi.fn(), disconnect: vi.fn(), success: vi.fn(), error: vi.fn(), can: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), pixAccount: { get: mocks.get, connect: mocks.connect, connectEfi: mocks.connectEfi, disconnect: mocks.disconnect } }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: mocks.can }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));

const t = messages.PixAccount;
const APP_ID = "Q2xpZW50X0lkXzEyMzQ1Njc4OTA=";
const off = { connected: false, environment: "test", webhookReady: false, appIdHint: null, updatedAt: null };
const on = { connected: true, environment: "test", webhookReady: true, appIdHint: "OTA=", updatedAt: "2026-12-10T15:00:00Z" };
const renderCard = () => render(<NextIntlClientProvider locale="en" messages={messages}><PixAccountCard /></NextIntlClientProvider>);

beforeEach(() => { for (const mock of Object.values(mocks)) mock.mockReset(); mocks.can.mockReturnValue(true); });
afterEach(cleanup);

describe("Pix payments card", () => {
  it("connects the Woovi account with the App ID and shows only its end", async () => {
    mocks.get.mockResolvedValue(off);
    mocks.connect.mockResolvedValue(on);
    renderCard();
    const input = await screen.findByLabelText(t.appIdLabel);
    fireEvent.change(input, { target: { value: `  ${APP_ID}` } });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await waitFor(() => expect(mocks.connect).toHaveBeenCalledWith(APP_ID));
    expect(await screen.findByText(t.on)).toBeTruthy();
    expect(screen.getByText(/OTA=/)).toBeTruthy();
    expect(screen.queryByLabelText(t.appIdLabel)).toBeNull();
    expect(mocks.success).toHaveBeenCalledWith(t.connected);
  });

  it("warns when the payment notice could not be registered", async () => {
    mocks.get.mockResolvedValue({ ...on, webhookReady: false });
    renderCard();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: t.retry })).toBeTruthy();
  });

  it("explains a refused App ID", async () => {
    mocks.get.mockResolvedValue(off);
    mocks.connect.mockRejectedValue(new ApiError(400, "x", "WOOVI_APP_ID_INVALID"));
    renderCard();
    fireEvent.change(await screen.findByLabelText(t.appIdLabel), { target: { value: APP_ID } });
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(messages.ApiErrors.woovi_app_id_invalid));
  });

  it("disconnects", async () => {
    mocks.get.mockResolvedValueOnce(on).mockResolvedValue(off);
    mocks.disconnect.mockResolvedValue(undefined);
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: t.disconnect }));
    await waitFor(() => expect(mocks.disconnect).toHaveBeenCalled());
    expect(await screen.findByText(t.off)).toBeTruthy();
  });

  it("is hidden for people without the settings permission and in borrowed sessions", async () => {
    mocks.can.mockReturnValue(false);
    const { container } = renderCard();
    expect(container.innerHTML).toBe("");
    expect(mocks.get).not.toHaveBeenCalled();
    cleanup();
    mocks.can.mockReturnValue(true);
    mocks.get.mockRejectedValue(new ApiError(403, "x", "PERMISSION_DENIED"));
    const second = renderCard();
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    await waitFor(() => expect(second.container.innerHTML).toBe(""));
  });

  it("connects an Efí account with the credentials, the .p12 and the Pix key", async () => {
    mocks.get.mockResolvedValue(off);
    mocks.connectEfi.mockResolvedValue({ ...on, provider: "efi", appIdHint: "1234", pixKey: "12345678000195" });
    renderCard();
    fireEvent.click(await screen.findByLabelText(t.providerEfi));
    expect(screen.queryByLabelText(t.appIdLabel)).toBeNull();
    const save = screen.getByRole("button", { name: t.save }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(t.efiClientId), { target: { value: " Client_Id_1234 " } });
    fireEvent.change(screen.getByLabelText(t.efiClientSecret), { target: { value: "Client_Secret_9" } });
    fireEvent.change(screen.getByLabelText(t.efiPixKey), { target: { value: "12.345.678/0001-95" } });
    expect(save.disabled).toBe(true);
    const file = new File([new Uint8Array([1, 2, 3])], "app.p12", { type: "application/x-pkcs12" });
    fireEvent.change(screen.getByLabelText(t.efiCertificate), { target: { files: [file] } });
    await screen.findByText(/app\.p12/);
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(mocks.connectEfi).toHaveBeenCalledWith({ clientId: "Client_Id_1234", clientSecret: "Client_Secret_9", certificate: "AQID", pixKey: "12.345.678/0001-95" }));
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(mocks.success).toHaveBeenCalledWith(t.connectedEfi);
    expect(await screen.findByText(/12345678000195/)).toBeTruthy();
    expect(screen.queryByLabelText(t.efiClientSecret)).toBeNull();
  });

  it("shows the Efí account and warns about open charges when switching", async () => {
    mocks.get.mockResolvedValue({ ...on, provider: "efi", appIdHint: "1234", pixKey: "a@b.com" });
    renderCard();
    expect(await screen.findByText(/Efí · Client ID ending in 1234 · key a@b.com/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.replace }));
    expect((screen.getByLabelText(t.providerEfi) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(t.switchWarning)).toBeTruthy();
  });
});
