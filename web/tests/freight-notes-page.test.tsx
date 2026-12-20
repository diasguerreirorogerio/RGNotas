// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FreightNotesPage from "@/app/(dashboard)/app/products/freight/page";
import type { FreightNote, FreightSyncState } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ companies: vi.fn(), list: vi.fn(), sync: vi.fn(), setAutoSync: vi.fn(), xml: vi.fn(), eventXml: vi.fn(), saveBlob: vi.fn(), can: vi.fn() }));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.saveBlob }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: mocks.can, fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, collectAll: async () => mocks.companies(), freightNotes: { list: mocks.list, sync: mocks.sync, setAutoSync: mocks.setAutoSync, xml: mocks.xml, eventXml: mocks.eventXml } };
});

const t = messages.Freight;
const KEY = "52261233444555000166570010000004561000004567";
const state: FreightSyncState = { lastNsu: "0", maxNsu: "0", nextAllowedAt: null, autoSync: false, lastSyncedAt: null, lastResult: null, lastMessage: null };
const note = (over: Partial<FreightNote> = {}): FreightNote => ({
  id: "f1", accessKey: KEY, number: "456", series: "1", issuerTaxId: "33444555000166", issuerName: "Transportes Rápidos", issuedAt: "2026-12-10T09:30:00-03:00",
  amount: "350.75", takerRole: "recipient", companyIsTaker: true, origin: "Anápolis/GO", destination: "Goiânia/GO", status: "authorized", events: [], ...over,
});
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><FreightNotesPage /></NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.can.mockReturnValue(true);
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
});
afterEach(cleanup);

describe("CT-e de frete", () => {
  it("lists the CT-e with carrier, route, who pays and events, and downloads the XML", async () => {
    mocks.list.mockResolvedValue({
      items: [note({ status: "cancelled", events: [{ id: "e1", eventType: "110111", description: "Cancelamento", occurredAt: "2026-12-11T10:00:00-03:00" }] }), note({ id: "f2", companyIsTaker: false, takerRole: "sender" })],
      total: 2, page: 1, pageSize: 20, sync: state,
    });
    mocks.xml.mockResolvedValue(new Blob(["<cteProc/>"]));
    mocks.eventXml.mockResolvedValue(new Blob(["<procEventoCTe/>"]));
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(table.getAllByText("Transportes Rápidos")).toHaveLength(2);
    expect(table.getAllByText("Anápolis/GO → Goiânia/GO")).toHaveLength(2);
    expect(table.getByText(t.taker.company)).toBeTruthy();
    expect(table.getByText(t.taker.sender)).toBeTruthy();
    expect(table.getByText(t.status.cancelled)).toBeTruthy();
    fireEvent.click(table.getByRole("button", { name: "Download the XML of the event Cancelamento" }));
    await waitFor(() => expect(mocks.eventXml).toHaveBeenCalledWith("c1", "e1"));
    fireEvent.click(table.getAllByRole("button", { name: "Download the XML of the CT-e 456" })[0]);
    await waitFor(() => expect(mocks.saveBlob).toHaveBeenLastCalledWith(expect.any(Blob), `${KEY}-procCTe.xml`));
  });

  it("fetches now, tells what came, and turns the hourly search on", async () => {
    mocks.list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, sync: state });
    mocks.sync.mockResolvedValue({ state: { ...state, lastResult: "documents" }, received: 3, waited: false });
    mocks.setAutoSync.mockResolvedValue({ ...state, autoSync: true });
    renderPage();
    expect(await screen.findByText(t.empty.title)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.sync.button }));
    expect(await screen.findByText("3 new CT-e arrived from the SEFAZ.")).toBeTruthy();
    const auto = screen.getByRole("checkbox", { name: new RegExp(t.auto.label) }) as HTMLInputElement;
    fireEvent.click(auto);
    await waitFor(() => expect(mocks.setAutoSync).toHaveBeenCalledWith("c1", true));
    await waitFor(() => expect(auto.checked).toBe(true));
    fireEvent.click(screen.getByRole("checkbox", { name: t.filters.takerOnly }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith("c1", { takerOnly: true }, 1, expect.anything()));
  });

  it("a role that cannot see product notes asks nothing", async () => {
    mocks.can.mockReturnValue(false);
    renderPage();
    expect(await screen.findByText(t.noPermission)).toBeTruthy();
    expect(mocks.list).not.toHaveBeenCalled();
  });
});
