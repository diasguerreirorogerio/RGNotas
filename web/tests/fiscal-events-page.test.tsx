// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FiscalEventsPage from "@/app/(dashboard)/app/events/page";
import { documentHref } from "@/lib/fiscal-events";
import type { FiscalEvent } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ companies: vi.fn(), list: vi.fn(), summary: vi.fn(), setDigest: vi.fn(), search: vi.fn(), health: vi.fn(), eventXml: vi.fn(), saveBlob: vi.fn(), can: vi.fn() }));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.saveBlob }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => ({ get: mocks.search }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: mocks.can, fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, collectAll: async () => mocks.companies(), fiscalEvents: { list: mocks.list, summary: mocks.summary, setDigest: mocks.setDigest, health: mocks.health }, purchaseNotes: { eventXml: mocks.eventXml } };
});

const t = messages.FiscalEvents;
const event = (over: Partial<FiscalEvent> = {}): FiscalEvent => ({
  id: "received:e1", source: "received", direction: "received", model: "nfe", occurredAt: "2026-12-12T09:00:00-03:00", eventType: "110110",
  description: "Carta de Correcao", status: "registered", documentId: "n1", documentNumber: "123", accessKey: "35261211222333000181550010000001231000001234",
  counterpartName: "Fornecedor Atacado", counterpartTaxId: "11222333000181", detail: "Corrigir o endereço", eventXmlId: "e1", ...over,
});
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><FiscalEventsPage /></NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.can.mockReturnValue(true);
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
  mocks.summary.mockResolvedValue({ unanswered: 4, deadlineSoon: 1, receivedCancellations: 2, rejectedIssued: 3 });
  mocks.health.mockResolvedValue({ purchaseNotes: null, freight: null, portal: null, certificate: null });
});
afterEach(cleanup);

describe("Painel de eventos", () => {
  it("shows the counters and the events, and downloads the XML of a received one", async () => {
    mocks.list.mockResolvedValue({ items: [event(), event({ id: "issued:x", source: "issued_nfe", direction: "issued", eventType: "110111", description: "Cancelamento", status: "rejected", eventXmlId: null, documentId: "d1", documentNumber: "77", counterpartName: "Cliente Bom", detail: "573 Duplicidade" })], total: 2, page: 1, pageSize: 50 });
    mocks.eventXml.mockResolvedValue(new Blob(["<procEventoNFe/>"]));
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(table.getByText("Corrigir o endereço")).toBeTruthy();
    expect(table.getByText("573 Duplicidade")).toBeTruthy();
    expect(table.getByText(t.status.rejected)).toBeTruthy();
    expect(screen.getByText(t.summary.unanswered.label)).toBeTruthy();
    expect(screen.getByText("4")).toBeTruthy();
    expect((table.getByRole("link", { name: "Note 77" }) as HTMLAnchorElement).getAttribute("href")).toBe("/app/nfe/d1");
    fireEvent.click(table.getByRole("button", { name: "Download the XML of the event Carta de Correcao" }));
    await waitFor(() => expect(mocks.eventXml).toHaveBeenCalledWith("c1", "e1"));
    expect(table.queryByRole("button", { name: "Download the XML of the event Cancelamento" })).toBeNull();
  });

  it("filters on the counter and on the fields, back to the first page", async () => {
    mocks.list.mockResolvedValue({ items: [event()], total: 1, page: 1, pageSize: 50 });
    renderPage();
    await screen.findByRole("table");
    expect(mocks.list).toHaveBeenLastCalledWith("c1", {}, 1, expect.anything());
    fireEvent.click(screen.getByRole("button", { name: t.summary.rejectedIssued.action }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith("c1", expect.objectContaining({ direction: "issued", status: "rejected" }), 1, expect.anything()));
    fireEvent.click(screen.getByRole("checkbox", { name: t.filters.actionable }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith("c1", expect.objectContaining({ actionable: true }), 1, expect.anything()));
    fireEvent.click(screen.getByRole("button", { name: t.filters.clear }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith("c1", {}, 1, expect.anything()));
  });

  it("opens on the company the e-mail names and turns the daily summary on", async () => {
    mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }, { id: "c2", legalName: "Beta Ltda", tradeName: "Beta" }]);
    mocks.search.mockImplementation((name: string) => (name === "company" ? "c2" : null));
    mocks.summary.mockResolvedValue({ unanswered: 0, deadlineSoon: 0, receivedCancellations: 0, rejectedIssued: 0, digest: false });
    mocks.list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
    mocks.setDigest.mockResolvedValue({ digest: true });
    renderPage();
    const toggle = (await screen.findByRole("checkbox", { name: new RegExp(t.digest.label) })) as HTMLInputElement;
    expect(mocks.list).toHaveBeenLastCalledWith("c2", {}, 1, expect.anything());
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(mocks.setDigest).toHaveBeenCalledWith("c2", true));
    await waitFor(() => expect(toggle.checked).toBe(true));
  });

  it("a role that sees no notes is told so and asks nothing", async () => {
    mocks.can.mockReturnValue(false);
    renderPage();
    expect(await screen.findByText(t.noPermission)).toBeTruthy();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("links each event to where its note opens", () => {
    expect(documentHref(event({ source: "issued_nfse", documentId: "i1" }))).toBe("/app/invoices/i1");
    expect(documentHref(event({ source: "answer" }))).toBe("/app/products/purchases");
    expect(documentHref(event({ source: "received_nfse", documentId: "p1" }))).toBe("/app/invoices/received");
    expect(documentHref(event({ source: "received_cte", documentId: "f1" }))).toBe("/app/products/freight");
    expect(documentHref(event({ documentId: null }))).toBeNull();
  });
});
