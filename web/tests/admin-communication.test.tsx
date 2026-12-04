// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminCommunicationPage from "@/app/(dashboard)/app/admin/communication/page";
import { PlatformBanner } from "@/components/dashboard/platform-banner";
import { ApiError } from "@/lib/api";
import { CLOUD_DEFAULT_CONFIG } from "@/lib/deployment-config";
import { DeploymentConfigProvider } from "@/lib/deployment-config-context";
import type { PlatformCommunicationSettings } from "@/lib/platform-admin";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), preview: vi.fn(), send: vi.fn(), status: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { communication: mocks.get, saveCommunication: mocks.save, broadcastPreview: mocks.preview, broadcast: mocks.send },
}));
vi.mock("@/lib/platform-status", () => ({ platformStatus: mocks.status }));

const t = messages.Admin.communication;
const settings = (over: Partial<PlatformCommunicationSettings> = {}): PlatformCommunicationSettings => ({
  banner: { message: null, level: "info", until: null },
  maintenance: { enabled: false, message: null },
  updatedAt: null,
  updatedByEmail: null,
  ...over,
});

function wrap(node: React.ReactNode, billingEnabled = true) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DeploymentConfigProvider config={{ ...CLOUD_DEFAULT_CONFIG, billingEnabled }}>{node}</DeploymentConfigProvider>
    </NextIntlClientProvider>,
  );
}
const region = async (name: string) => within(await screen.findByRole("region", { name }));

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.get.mockResolvedValue(settings());
});
afterEach(cleanup);

describe("Admin → Comunicação", () => {
  it("publishes the banner with its type and end, trimmed", async () => {
    mocks.save.mockImplementation(async (body) => settings({ banner: { ...body.banner } }));
    wrap(<AdminCommunicationPage />);
    const banner = await region(t.banner.title);
    const publish = banner.getByRole("button", { name: t.banner.publish }) as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    fireEvent.change(banner.getByLabelText(t.banner.message), { target: { value: "  Manutenção domingo  " } });
    fireEvent.change(banner.getByLabelText(t.banner.level), { target: { value: "warning" } });
    fireEvent.change(banner.getByLabelText(t.banner.until), { target: { value: "2026-12-07T23:00" } });
    fireEvent.click(publish);
    await banner.findByText(t.saved);
    expect(mocks.save).toHaveBeenCalledWith({
      banner: { message: "Manutenção domingo", level: "warning", until: new Date("2026-12-07T23:00").toISOString() },
    });
    expect(banner.getByRole("button", { name: t.banner.remove })).toBeTruthy();
  });

  it("removes the banner", async () => {
    mocks.get.mockResolvedValue(settings({ banner: { message: "Aviso", level: "info", until: null } }));
    mocks.save.mockResolvedValue(settings());
    wrap(<AdminCommunicationPage />);
    const banner = await region(t.banner.title);
    fireEvent.click(banner.getByRole("button", { name: t.banner.remove }));
    await banner.findByText(t.banner.removed);
    expect(mocks.save).toHaveBeenCalledWith({ banner: { message: null, level: "info", until: null } });
  });

  it("asks before turning maintenance on, and turns it off", async () => {
    mocks.save
      .mockResolvedValueOnce(settings({ maintenance: { enabled: true, message: "Volto às 23h" } }))
      .mockResolvedValueOnce(settings());
    wrap(<AdminCommunicationPage />);
    const block = await region(t.maintenance.title);
    expect(block.getByText(t.maintenance.off)).toBeTruthy();
    fireEvent.change(block.getByLabelText(t.maintenance.message), { target: { value: "Volto às 23h" } });
    fireEvent.click(block.getByRole("button", { name: t.maintenance.turnOn }));
    expect(mocks.save).not.toHaveBeenCalled();
    fireEvent.click(block.getByRole("button", { name: t.maintenance.confirmOn }));
    await block.findByText(t.maintenance.on);
    expect(mocks.save).toHaveBeenLastCalledWith({ maintenance: { enabled: true, message: "Volto às 23h" } });
    fireEvent.click(block.getByRole("button", { name: t.maintenance.turnOff }));
    await block.findByText(t.maintenance.off);
    expect(mocks.save).toHaveBeenLastCalledWith({ maintenance: { enabled: false, message: "Volto às 23h" } });
  });

  it("sends the e-mail only after the preview, with the number seen", async () => {
    mocks.preview.mockResolvedValue({ recipients: 12, tooMany: false });
    mocks.send.mockResolvedValue({ sent: 12 });
    wrap(<AdminCommunicationPage />);
    const block = await region(t.broadcast.title);
    expect(block.queryByRole("button", { name: /Send to/ })).toBeNull();
    fireEvent.change(block.getByLabelText(t.broadcast.segment), { target: { value: "paying" } });
    fireEvent.change(block.getByLabelText(t.broadcast.subject), { target: { value: " Novidade " } });
    fireEvent.change(block.getByLabelText(t.broadcast.body), { target: { value: "Agora tem NFC-e no painel." } });
    fireEvent.click(block.getByRole("button", { name: t.broadcast.preview }));
    await block.findByText("12 people will receive it.");
    expect(mocks.preview).toHaveBeenCalledWith("paying");
    fireEvent.click(block.getByRole("button", { name: "Send to 12 people" }));
    await block.findByText("12 people got the e-mail.");
    expect(mocks.send).toHaveBeenCalledWith({ segment: "paying", subject: "Novidade", body: "Agora tem NFC-e no painel.", expectedRecipients: 12 });
  });

  it("asks for a new preview when the group changes or the API says it changed", async () => {
    mocks.preview.mockResolvedValue({ recipients: 3, tooMany: false });
    mocks.send.mockRejectedValue(new ApiError(409, "changed", "ERROR_BROADCAST_RECIPIENTS_CHANGED"));
    wrap(<AdminCommunicationPage />);
    const block = await region(t.broadcast.title);
    fireEvent.change(block.getByLabelText(t.broadcast.subject), { target: { value: "Oi gente" } });
    fireEvent.change(block.getByLabelText(t.broadcast.body), { target: { value: "Mensagem de teste aqui" } });
    fireEvent.click(block.getByRole("button", { name: t.broadcast.preview }));
    await block.findByRole("button", { name: "Send to 3 people" });
    fireEvent.change(block.getByLabelText(t.broadcast.segment), { target: { value: "free" } });
    expect(block.queryByRole("button", { name: "Send to 3 people" })).toBeNull();
    fireEvent.change(block.getByLabelText(t.broadcast.segment), { target: { value: "all" } });
    fireEvent.click(await block.findByRole("button", { name: "Send to 3 people" }));
    expect((await block.findByRole("alert")).textContent).toBe(messages.ApiErrors.broadcast_recipients_changed);
    expect(block.queryByRole("button", { name: "Send to 3 people" })).toBeNull();
  });

  it("with billing off offers only the whole base", async () => {
    wrap(<AdminCommunicationPage />, false);
    const block = await region(t.broadcast.title);
    const options = [...(block.getByLabelText(t.broadcast.segment) as HTMLSelectElement).options].map((o) => o.value);
    expect(options).toEqual(["all"]);
  });
});

describe("dashboard banner", () => {
  it("shows the banner, closes it, and tells the layout about maintenance", async () => {
    mocks.status.mockResolvedValue({ banner: { message: "Domingo tem manutenção", level: "warning" }, maintenance: { enabled: true, message: "Já volto" } });
    const onMaintenance = vi.fn();
    wrap(<PlatformBanner onMaintenance={onMaintenance} />);
    const banner = await screen.findByRole("status");
    expect(banner.textContent).toContain("Domingo tem manutenção");
    expect(banner.className).toContain("banner-warn");
    expect(onMaintenance).toHaveBeenCalledWith("Já volto");
    fireEvent.click(screen.getByRole("button", { name: messages.PlatformBanner.close }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("shows nothing without a banner or when the status fails", async () => {
    mocks.status.mockRejectedValue(new Error("down"));
    wrap(<PlatformBanner />);
    await waitFor(() => expect(mocks.status).toHaveBeenCalled());
    expect(screen.queryByRole("status")).toBeNull();
  });
});
