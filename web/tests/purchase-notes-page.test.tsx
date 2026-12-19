// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PurchaseNotesPage from "@/app/(dashboard)/app/products/purchases/page";
import type { ProductImportResult, PurchaseNote, PurchaseNotePage } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ companies: vi.fn(), list: vi.fn(), sync: vi.fn(), setAutoSync: vi.fn(), requestXml: vi.fn(), xml: vi.fn(), importToProducts: vi.fn(), manifest: vi.fn(), events: vi.fn(), eventXml: vi.fn(), zip: vi.fn(), queueXml: vi.fn(), setAutoRequestXml: vi.fn(), saveBlob: vi.fn() }));
vi.mock("@/lib/download", () => ({ saveBlob: mocks.saveBlob }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "test" }) }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return {
    ...api,
    collectAll: async () => mocks.companies(),
    purchaseNotes: { list: mocks.list, sync: mocks.sync, setAutoSync: mocks.setAutoSync, requestXml: mocks.requestXml, xml: mocks.xml, importToProducts: mocks.importToProducts, manifest: mocks.manifest, events: mocks.events, eventXml: mocks.eventXml, zip: mocks.zip, queueXml: mocks.queueXml, setAutoRequestXml: mocks.setAutoRequestXml },
  };
});

const t = messages.Products.purchases;
const note = (over: Partial<PurchaseNote> = {}): PurchaseNote => ({
  id: "n1", companyId: "c1", accessKey: "35261212345678000195550010000012341000012345", nsu: "000000000000001",
  issuerTaxId: "12345678000195", issuerName: "Fornecedor Atacado", issuedAt: "2026-12-10T10:00:00-03:00", totalAmount: "273.33",
  status: "authorized", hasFullXml: false, awarenessSentAt: null, manifestation: null, manifestationAt: null, manifestationReason: null, importedAt: null, stockAddedAt: null, xmlRequestedAt: null, xmlRequestError: null, createdAt: "2026-12-10T13:00:00Z", ...over,
});
const pageOf = (items: PurchaseNote[]): PurchaseNotePage => ({
  items, total: items.length, page: 1, pageSize: 20,
  sync: { lastNsu: "000000000000001", maxNsu: "000000000000001", nextAllowedAt: null, autoSync: false, autoRequestXml: false, lastSyncedAt: null, lastResult: null, lastMessage: null },
});
const preview: ProductImportResult = {
  dryRun: true, totals: { rows: 2, created: 2, updated: 0, invalid: 0, duplicate: 0 }, existing: 0, limit: 500, overLimit: false, unknownColumns: [],
  rows: [{ line: 1, source: { file: "x.xml", item: 1 }, status: "created", description: "Farinha", code: "F1", ncm: "11010010", cfop: "5102", unit: "KG", unitPrice: 5, errors: [] }],
};
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><PurchaseNotesPage /></NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
});
afterEach(cleanup);

describe("Purchase notes page", () => {
  it("lists the notes and searches the SEFAZ only on the click", async () => {
    mocks.list.mockResolvedValue(pageOf([note()]));
    mocks.sync.mockResolvedValue({ state: pageOf([]).sync, received: 3, waited: false });
    renderPage();
    expect(within(await screen.findByRole("table")).getByText("Fornecedor Atacado")).toBeTruthy();
    expect(mocks.sync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.sync.button }));
    await waitFor(() => expect(mocks.sync).toHaveBeenCalledWith("c1"));
    expect(await screen.findByText("3 new notes came from the SEFAZ.")).toBeTruthy();
  });

  it("asks for the full XML only when the person clicks", async () => {
    mocks.list.mockResolvedValueOnce(pageOf([note()])).mockResolvedValue(pageOf([note({ hasFullXml: true, awarenessSentAt: "2026-12-17T12:00:00Z" })]));
    mocks.requestXml.mockResolvedValue({ note: note({ hasFullXml: true }), pending: false });
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(mocks.requestXml).not.toHaveBeenCalled();
    fireEvent.click(table.getByRole("button", { name: "Download the full XML of the note from Fornecedor Atacado" }));
    await waitFor(() => expect(mocks.requestXml).toHaveBeenCalledWith("c1", "n1"));
    expect(await within(screen.getByRole("table")).findByRole("button", { name: "Import into products the items of the note from Fornecedor Atacado" })).toBeTruthy();
  });

  it("previews the items first and saves them only after the confirmation", async () => {
    mocks.list.mockResolvedValue(pageOf([note({ hasFullXml: true })]));
    mocks.importToProducts.mockResolvedValueOnce(preview).mockResolvedValueOnce({ ...preview, dryRun: false });
    renderPage();
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "Import into products the items of the note from Fornecedor Atacado" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: messages.Products.importXml.checkSource }));
    await waitFor(() => expect(mocks.importToProducts).toHaveBeenCalledWith("c1", "n1", 0, true, false));
    expect(await dialog.findByText(/Farinha/)).toBeTruthy();
    expect(mocks.importToProducts).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog.getByRole("button", { name: /Save 2/ }));
    await waitFor(() => expect(mocks.importToProducts).toHaveBeenLastCalledWith("c1", "n1", 0, false, false));
  });

  it("offers nothing to do on a cancelled note but its events", async () => {
    mocks.list.mockResolvedValue(pageOf([note({ status: "cancelled" })]));
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(table.getByText(t.status.cancelled)).toBeTruthy();
    expect(table.getAllByRole("button").map((b) => b.textContent)).toEqual([t.events.open]);
  });

  it("lists the events of a note and downloads the XML of one", async () => {
    mocks.list.mockResolvedValue(pageOf([note({ status: "cancelled" })]));
    mocks.events.mockResolvedValue([{
      id: "e1", accessKey: note().accessKey, nsu: "000000000000002", eventType: "110110", sequence: 2, occurredAt: "2026-12-12T09:00:00-03:00",
      registeredAt: null, authorTaxId: "12345678000195", authorOrgan: "35", description: "Carta de Correcao", detail: "Corrigir o endereço",
      protocol: "135260000001000", full: true, createdAt: "2026-12-12T12:00:00Z",
    }]);
    mocks.eventXml.mockResolvedValue(new Blob(["<procEventoNFe/>"]));
    renderPage();
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "See the events of the note from Fornecedor Atacado" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(await dialog.findByText("Corrigir o endereço")).toBeTruthy();
    expect(dialog.getByText("Protocol 135260000001000")).toBeTruthy();
    await waitFor(() => expect(mocks.events).toHaveBeenCalledWith("c1", "n1", expect.anything()));
    fireEvent.click(dialog.getByRole("button", { name: "Download the XML of the event Carta de Correcao" }));
    await waitFor(() => expect(mocks.eventXml).toHaveBeenCalledWith("c1", "e1"));
    expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), `${note().accessKey}-110110-2.xml`);
  });

  it("confirms the operation at the SEFAZ only after the person picks the answer and sends", async () => {
    mocks.list.mockResolvedValueOnce(pageOf([note()])).mockResolvedValue(pageOf([note({ manifestation: "confirmed", manifestationAt: "2026-12-18T12:00:00Z" })]));
    mocks.manifest.mockResolvedValue(note({ manifestation: "confirmed", manifestationAt: "2026-12-18T12:00:00Z" }));
    renderPage();
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "Answer the SEFAZ about the note from Fornecedor Atacado" }));
    const dialog = within(screen.getByRole("dialog"));
    const send = dialog.getByRole("button", { name: t.answer.send });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(dialog.getByRole("radio", { name: /Confirm the operation/ }));
    expect(mocks.manifest).not.toHaveBeenCalled();
    fireEvent.click(send);
    await waitFor(() => expect(mocks.manifest).toHaveBeenCalledWith("c1", "n1", "confirmed", undefined));
    expect(await screen.findByText("The SEFAZ registered the confirmation of the note from Fornecedor Atacado.")).toBeTruthy();
    const table = within(screen.getByRole("table"));
    expect(await table.findByText(t.answer.badge.confirmed)).toBeTruthy();
    expect(table.queryByRole("button", { name: "Answer the SEFAZ about the note from Fornecedor Atacado" })).toBeNull();
  });

  it("an operation not carried out needs a reason of 15 characters before anything is sent", async () => {
    mocks.list.mockResolvedValue(pageOf([note()]));
    mocks.manifest.mockResolvedValue(note({ manifestation: "not_done", manifestationAt: "2026-12-18T12:00:00Z", manifestationReason: "Pedido cancelado antes da entrega" }));
    renderPage();
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "Answer the SEFAZ about the note from Fornecedor Atacado" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("radio", { name: /Operation not carried out/ }));
    const reason = dialog.getByRole("textbox", { name: /Reason/ });
    fireEvent.change(reason, { target: { value: "curto" } });
    fireEvent.click(dialog.getByRole("button", { name: t.answer.send }));
    expect(await dialog.findByText("Write the reason with 15 to 255 characters.")).toBeTruthy();
    expect(mocks.manifest).not.toHaveBeenCalled();
    fireEvent.change(reason, { target: { value: "  Pedido cancelado antes da entrega " } });
    fireEvent.click(dialog.getByRole("button", { name: t.answer.send }));
    await waitFor(() => expect(mocks.manifest).toHaveBeenCalledWith("c1", "n1", "not_done", "Pedido cancelado antes da entrega"));
  });

  it("shows the SEFAZ refusal in the dialog and keeps the note unanswered", async () => {
    const { ApiError } = await import("@/lib/api");
    mocks.list.mockResolvedValue(pageOf([note()]));
    mocks.manifest.mockRejectedValue(new ApiError(422, "x", "PURCHASE_NOTE_MANIFESTATION_REJECTED"));
    renderPage();
    fireEvent.click(within(await screen.findByRole("table")).getByRole("button", { name: "Answer the SEFAZ about the note from Fornecedor Atacado" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("radio", { name: /I don't recognize this note/ }));
    fireEvent.click(dialog.getByRole("button", { name: t.answer.send }));
    expect(await dialog.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("downloads the period as a ZIP, or only the marked notes", async () => {
    mocks.list.mockResolvedValue(pageOf([note(), note({ id: "n2", issuerName: "Distribuidora Sul" })]));
    mocks.zip.mockResolvedValue(new Blob(["zip"]));
    renderPage();
    const table = within(await screen.findByRole("table"));
    fireEvent.change(screen.getByLabelText(t.zip.from), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText(t.zip.to), { target: { value: "2026-12-18" } });
    fireEvent.click(screen.getByRole("button", { name: t.zip.period }));
    await waitFor(() => expect(mocks.zip).toHaveBeenCalledWith("c1", { from: "2026-12-01", to: "2026-12-18" }));
    expect(mocks.saveBlob).toHaveBeenCalledWith(expect.any(Blob), "notas-de-compra-2026-12-01-a-2026-12-18.zip");
    fireEvent.click(table.getByRole("checkbox", { name: "Mark the note from Distribuidora Sul for the ZIP" }));
    fireEvent.click(screen.getByRole("button", { name: "Download the marked note as ZIP" }));
    await waitFor(() => expect(mocks.zip).toHaveBeenLastCalledWith("c1", { ids: ["n2"] }));
    expect(screen.queryByLabelText(t.zip.from)).toBeNull();
  });

  it("asks for the full XML of the marked notes only after the confirmation", async () => {
    mocks.list.mockResolvedValueOnce(pageOf([note(), note({ id: "n2", issuerName: "Distribuidora Sul" })]))
      .mockResolvedValue(pageOf([note({ xmlRequestedAt: "2026-12-19T01:00:00Z" }), note({ id: "n2", issuerName: "Distribuidora Sul", xmlRequestedAt: "2026-12-19T01:00:00Z" })]));
    mocks.queueXml.mockResolvedValue({ queued: 2, skipped: 0 });
    renderPage();
    const table = within(await screen.findByRole("table"));
    fireEvent.click(table.getByRole("checkbox", { name: "Mark the note from Fornecedor Atacado for the ZIP" }));
    fireEvent.click(table.getByRole("checkbox", { name: "Mark the note from Distribuidora Sul for the ZIP" }));
    fireEvent.click(screen.getByRole("button", { name: "Ask for the full XML of the 2 marked notes" }));
    expect(mocks.queueXml).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("group", { name: t.queue.confirmLabel })).getByRole("button", { name: t.queue.send }));
    await waitFor(() => expect(mocks.queueXml).toHaveBeenCalledWith("c1", ["n1", "n2"]));
    expect(await screen.findByText(/2 notes went into the queue/)).toBeTruthy();
    expect((await within(screen.getByRole("table")).findAllByText(t.status.queued)).length).toBe(2);
  });

  it("turns on the full XML of every new note only on the click", async () => {
    mocks.list.mockResolvedValue(pageOf([note()]));
    mocks.setAutoRequestXml.mockResolvedValue({ ...pageOf([]).sync, autoRequestXml: true });
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("checkbox", { name: t.autoXml.label }));
    await waitFor(() => expect(mocks.setAutoRequestXml).toHaveBeenCalledWith("c1", true));
  });

  it("a note already answered offers no second answer", async () => {
    mocks.list.mockResolvedValue(pageOf([note({ manifestation: "unknown", manifestationAt: "2026-12-18T12:00:00Z" })]));
    renderPage();
    const table = within(await screen.findByRole("table"));
    expect(table.getByText(t.answer.badge.unknown)).toBeTruthy();
    expect(table.queryByRole("button", { name: "Answer the SEFAZ about the note from Fornecedor Atacado" })).toBeNull();
  });
});
