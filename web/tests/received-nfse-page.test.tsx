// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReceivedNfsePage from "@/app/(dashboard)/app/invoices/received/page";
import type { ReceivedNfse } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ companies: vi.fn(), list: vi.fn(), xml: vi.fn(), saveBlob: vi.fn(), can: vi.fn() }));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.saveBlob }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: mocks.can, fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, collectAll: async () => mocks.companies(), receivedNfse: { list: mocks.list, xml: mocks.xml } };
});

const t = messages.ReceivedNfse;
const KEY = "52087071161469487000140100000000000000000000000000";
const note = (over: Partial<ReceivedNfse> = {}): ReceivedNfse => ({
  id: "d1", accessKey: KEY, issuerTaxId: "61469487000140", issuerName: "Greenflow Software", number: "1", issuedAt: "2026-10-16T20:33:11-03:00",
  amount: 49.9, service: "Processamento de dados", receivedAt: "2026-10-17T10:00:00Z", status: "active", events: [], ...over,
});
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><ReceivedNfsePage /></NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.can.mockReturnValue(true);
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
});
afterEach(cleanup);

describe("NFS-e recebidas", () => {
  it("lists the received notes with provider, value and events, and downloads the XML", async () => {
    mocks.list.mockResolvedValue({
      items: [note({ status: "cancelled", events: [{ id: "e1", eventType: "CANCELAMENTO", at: "2026-10-20T10:00:00Z" }] }), note({ id: "d2", issuerName: null, issuerTaxId: "99888777000166", amount: null })],
      total: 2, page: 1, pageSize: 20,
    });
    mocks.xml.mockResolvedValue(new Blob(["<NFSe/>"]));
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(table.getByText("Greenflow Software")).toBeTruthy();
    expect(table.getByText("61.469.487/0001-40 · no. 1")).toBeTruthy();
    expect(table.getByText(t.status.cancelled)).toBeTruthy();
    expect(table.getByText("99.888.777/0001-66")).toBeTruthy();
    expect(table.getByText("99.888.777/0001-66 · no. 1")).toBeTruthy();
    fireEvent.click(table.getByRole("button", { name: "Download the XML of the event Cancellation" }));
    await waitFor(() => expect(mocks.xml).toHaveBeenCalledWith("c1", "e1"));
    fireEvent.click(table.getAllByRole("button", { name: `Download the XML of the NFS-e ${KEY}` })[0]);
    await waitFor(() => expect(mocks.saveBlob).toHaveBeenLastCalledWith(expect.any(Blob), `${KEY}-nfse.xml`));
  });

  it("filters by period and search, back to the first page", async () => {
    mocks.list.mockResolvedValue({ items: [note()], total: 1, page: 1, pageSize: 20 });
    renderPage();
    await screen.findByRole("table");
    expect(mocks.list).toHaveBeenLastCalledWith("c1", {}, 1, expect.anything());
    fireEvent.change(screen.getByLabelText(t.filters.from), { target: { value: "2026-12-01" } });
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith("c1", expect.objectContaining({ from: "2026-12-01" }), 1, expect.anything()));
    fireEvent.change(screen.getByLabelText(t.filters.search), { target: { value: "greenflow" } });
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith("c1", expect.objectContaining({ q: "greenflow" }), 1, expect.anything()));
  });

  it("says when there is none, and asks nothing for a role without service notes", async () => {
    mocks.list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
    renderPage();
    expect(await screen.findByText(t.empty.title)).toBeTruthy();
    cleanup();
    mocks.list.mockClear();
    mocks.can.mockReturnValue(false);
    renderPage();
    expect(await screen.findByText(t.noPermission)).toBeTruthy();
    expect(mocks.list).not.toHaveBeenCalled();
  });
});
