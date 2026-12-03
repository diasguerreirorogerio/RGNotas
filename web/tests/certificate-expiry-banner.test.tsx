// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CertificateExpiryBanner } from "@/components/dashboard/certificate-expiry-banner";
import messages from "@/messages/pt.json";

const mocks = vi.hoisted(() => ({ expiring: vi.fn() }));
vi.mock("@/lib/api", async (original) => {
  const actual = await original<typeof import("@/lib/api")>();
  return { ...actual, certificates: { ...actual.certificates, expiring: mocks.expiring } };
});

beforeEach(() => localStorage.clear());
afterEach(cleanup);
const renderBanner = () => render(<NextIntlClientProvider locale="pt" messages={messages}><CertificateExpiryBanner environment="t:live" /></NextIntlClientProvider>);
const row = (over: Partial<{ companyId: string; companyName: string; validUntil: string; daysLeft: number; expired: boolean }> = {}) => ({
  companyId: "c1", companyName: "Acme", validUntil: "2026-12-20T00:00:00.000Z", daysLeft: 12, expired: false, ...over,
});

describe("CertificateExpiryBanner", () => {
  it("stays silent when no certificate is close to expiring", async () => {
    mocks.expiring.mockResolvedValue([]);
    const { container } = renderBanner();
    await vi.waitFor(() => expect(mocks.expiring).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("lists each company with the days left and a link to its certificate", async () => {
    mocks.expiring.mockResolvedValue([row(), row({ companyId: "c2", companyName: "Beta", daysLeft: 1 })]);
    renderBanner();
    expect(await screen.findByText(/2 certificados digitais vencem em breve/)).toBeTruthy();
    expect(screen.getByText(/vence em 12 dias/)).toBeTruthy();
    expect(screen.getByText(/vence amanhã/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Acme" }).getAttribute("href")).toBe("/app/companies/c1#certificado");
  });

  it("can be closed for the day while nothing has expired", async () => {
    mocks.expiring.mockResolvedValue([row()]);
    const { container } = renderBanner();
    fireEvent.click(await screen.findByRole("button", { name: "Fechar aviso" }));
    expect(container.textContent).toBe("");
  });

  it("an expired certificate cannot be dismissed", async () => {
    mocks.expiring.mockResolvedValue([row({ expired: true, daysLeft: -2 })]);
    renderBanner();
    expect(await screen.findByText(/Há certificado digital vencido/)).toBeTruthy();
    expect(screen.getByText(/venceu em/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fechar aviso" })).toBeNull();
  });
});
