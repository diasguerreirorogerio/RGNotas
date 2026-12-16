// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductionReadinessCard } from "@/components/companies/production-readiness-card";
import { AccountNfeLive } from "@/components/admin/account-nfe-live";
import type { PlatformWorkspace } from "@/lib/platform-admin";
import messages from "@/messages/pt.json";

const mocks = vi.hoisted(() => ({ readiness: vi.fn(), setNfeLive: vi.fn() }));
vi.mock("@/lib/nfe", async (original) => ({
  ...(await original<typeof import("@/lib/nfe")>()),
  getProductionReadiness: mocks.readiness,
}));
vi.mock("@/lib/platform-admin", async (original) => {
  const actual = await original<typeof import("@/lib/platform-admin")>();
  return { ...actual, platformAdmin: { ...actual.platformAdmin, setNfeLive: mocks.setNfeLive } };
});

const wrap = (node: React.ReactNode) => render(<NextIntlClientProvider locale="pt" messages={messages}>{node}</NextIntlClientProvider>);

beforeEach(() => { vi.clearAllMocks(); });
afterEach(cleanup);

describe("ProductionReadinessCard", () => {
  it("lists what is done and what is missing, with the GO QR Code to confirm by hand", async () => {
    mocks.readiness.mockResolvedValue({
      nfeReady: false,
      nfceReady: false,
      items: [
        { id: "platform_switch", status: "pending", model: null },
        { id: "nfe_authorized", status: "ok", model: 55 },
        { id: "live_company_data", status: "pending", model: null, details: { missing: ["state_registration"] } },
        { id: "numbers_voided", status: "pending", model: null, optional: true },
        { id: "nfce_qr_code", status: "manual", model: 65, details: { uf: "GO" } },
      ],
    });
    wrap(<ProductionReadinessCard companyId="c1" />);
    await screen.findByText("NF-e ainda não pronta");
    expect(screen.getByText("NFC-e ainda não pronta")).toBeTruthy();
    expect(screen.getByText("Falta: state_registration")).toBeTruthy();
    expect(screen.getByText(/A SEFAZ-GO precisa confirmar/)).toBeTruthy();
    expect(screen.getByText(/recomendado/)).toBeTruthy();
    const done = screen.getByText("Teste: NF-e autorizada em homologação").closest("li");
    expect(done?.getAttribute("data-status")).toBe("ok");
    expect(mocks.readiness).toHaveBeenCalledWith("c1", expect.anything());
  });

  it("says when the list cannot be read", async () => {
    mocks.readiness.mockRejectedValue(new Error("boom"));
    wrap(<ProductionReadinessCard companyId="c1" />);
    expect((await screen.findByRole("alert")).textContent).toBeTruthy();
  });
});

const workspace = (nfeLiveEnabledAt: string | null) => ({ tenantId: "t1", nfeLiveEnabledAt }) as unknown as PlatformWorkspace;

describe("AccountNfeLive", () => {
  it("releases production with a reason and refreshes the account", async () => {
    mocks.setNfeLive.mockResolvedValue({ nfeLiveEnabledAt: "2026-12-16T12:00:00Z" });
    const onChanged = vi.fn();
    wrap(<AccountNfeLive workspace={workspace(null)} onChanged={onChanged} />);
    expect(screen.getByText("Produção da NF-e e NFC-e não liberada para esta conta.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Liberar produção" }));
    const confirm = screen.getByRole("button", { name: "Confirmar liberação" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Motivo (fica na auditoria)"), { target: { value: "homologação concluída" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(mocks.setNfeLive).toHaveBeenCalledWith("t1", { enabled: true, reason: "homologação concluída" });
  });

  it("shows the release date and takes it back", async () => {
    mocks.setNfeLive.mockResolvedValue({ nfeLiveEnabledAt: null });
    wrap(<AccountNfeLive workspace={workspace("2026-12-10T12:00:00Z")} onChanged={vi.fn()} />);
    expect(screen.getByText("Produção liberada")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retirar liberação" }));
    fireEvent.change(screen.getByLabelText("Motivo (fica na auditoria)"), { target: { value: "pedido do cliente" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar retirada" }));
    await waitFor(() => expect(mocks.setNfeLive).toHaveBeenCalledWith("t1", { enabled: false, reason: "pedido do cliente" }));
  });
});
