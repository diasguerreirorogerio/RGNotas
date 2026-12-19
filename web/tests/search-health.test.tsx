// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchHealth } from "@/components/events/search-health";
import type { FiscalEventsHealth } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ health: vi.fn(), recoverNsu: vi.fn() }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, fiscalEvents: { health: mocks.health }, purchaseNotes: { recoverNsu: mocks.recoverNsu } };
});

const t = messages.FiscalEvents.health;
const later = new Date(Date.now() + 30 * 60_000).toISOString();
const health = (over: Partial<FiscalEventsHealth> = {}): FiscalEventsHealth => ({
  purchaseNotes: {
    autoSync: true, lastSyncedAt: "2026-12-19T10:00:00Z", lastResult: "throttled", lastMessage: "Consumo indevido", nextAllowedAt: later,
    lastNsu: "000000000000006", maxNsu: "000000000000008", missingNsus: ["000000000000005", "000000000000004"], missingCount: 2,
  },
  freight: null,
  portal: { lastRunAt: "2026-12-19T09:00:00Z", nextRunAt: null, failures: 2, lastError: "timeout" },
  certificate: { validUntil: "2027-01-03T12:00:00Z", daysLeft: 10 },
  ...over,
});
const renderCard = (canChange = true) => render(<NextIntlClientProvider locale="en" messages={messages}><SearchHealth companyId="c1" canChange={canChange} /></NextIntlClientProvider>);

beforeEach(() => { mocks.health.mockReset(); mocks.recoverNsu.mockReset(); });
afterEach(cleanup);

describe("Saúde da busca", () => {
  it("shows each reading, the certificate and the gaps", async () => {
    mocks.health.mockResolvedValue(health());
    renderCard();
    expect(await screen.findByText(t.title)).toBeTruthy();
    expect(screen.getByText(/Stopped by the SEFAZ until/)).toBeTruthy();
    expect(screen.getByText(/2 documents left to read/)).toBeTruthy();
    expect(screen.getByText(t.never)).toBeTruthy();
    expect(screen.getByText("2 failures in a row")).toBeTruthy();
    expect(screen.getByText("expires in 10 days")).toBeTruthy();
    expect(screen.getByText(/2 NSUs have no document kept/)).toBeTruthy();
  });

  it("reads one NSU again and says what it brought", async () => {
    mocks.health.mockResolvedValue(health());
    mocks.recoverNsu.mockResolvedValue({ nsu: "000000000000005", result: "documents", kept: 1, ignored: 0 });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Read the NSU 5 again" }));
    await waitFor(() => expect(mocks.recoverNsu).toHaveBeenCalledWith("c1", "000000000000005"));
    expect(await screen.findByText("The NSU 5 brought one document, now kept.")).toBeTruthy();
    expect(mocks.health).toHaveBeenCalledTimes(2);
  });

  it("offers no button to a role that cannot change, and warns with no certificate", async () => {
    mocks.health.mockResolvedValue(health({ certificate: null }));
    renderCard(false);
    expect(await screen.findByText(t.noCertificate)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read the NSU 5 again" })).toBeNull();
  });
});
