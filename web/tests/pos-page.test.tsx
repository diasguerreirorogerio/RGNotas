// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PosPage from "@/app/(dashboard)/app/pos/page";
import type { ProductFavorite } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ cashCurrent: vi.fn(), cashAttach: vi.fn(), customers: vi.fn(), list: vi.fn(), companies: vi.fn(), createNfce: vi.fn(), getNfe: vi.fn(), nfeFile: vi.fn(), printPdf: vi.fn(), creditAccount: vi.fn(), rules: vi.fn(), sellers: vi.fn(), linkSale: vi.fn(), auth: { fiscalEnvironment: "test", features: { nfeProduction: false } } }));
vi.mock("@/lib/auth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, collectAll: async () => mocks.companies(), productFavorites: { list: mocks.list, save: vi.fn(), remove: vi.fn() }, customers: { list: mocks.customers }, storeCredit: { accounts: vi.fn(), account: mocks.creditAccount, setTerms: vi.fn() }, priceRules: { list: mocks.rules }, salespeople: { list: mocks.sellers, linkSale: mocks.linkSale } };
});
vi.mock("@/lib/cash-sessions", async (original) => {
  const cash = await original<typeof import("@/lib/cash-sessions")>();
  return { ...cash, cashSessions: { ...cash.cashSessions, current: mocks.cashCurrent, attach: mocks.cashAttach } };
});
vi.mock("@/lib/nfe", async (original) => {
  const nfe = await original<typeof import("@/lib/nfe")>();
  return { ...nfe, createNfce: mocks.createNfce, getNfe: mocks.getNfe, nfeFile: mocks.nfeFile };
});
vi.mock("@/lib/print", async (original) => {
  const print = await original<typeof import("@/lib/print")>();
  return { ...print, printPdf: mocks.printPdf };
});

const product = (id: string, description: string, code: string, gtin: string | null, unitPrice: number): ProductFavorite => ({ id, companyId: "c1", description, code, gtin, ncm: "61091000", cest: null, cfop: "5102", unit: "UN", unitPrice, csosn: null, origin: null, createdAt: "2026-11-01T00:00:00Z" });
const t = messages.Pos;
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><PosPage /></NextIntlClientProvider>);

beforeEach(() => {
  localStorage.clear();
  mocks.auth = { fiscalEnvironment: "test", features: { nfeProduction: false } };
  mocks.customers.mockReset(); mocks.customers.mockResolvedValue({ items: [{ taxId: "52998224725", name: "Maria da Silva", email: "maria@example.com", lastUsedAt: "", createdAt: "", updatedAt: "" }], hasMore: false, nextCursor: null });
  mocks.creditAccount.mockReset();
  mocks.rules.mockReset(); mocks.rules.mockResolvedValue([]);
  mocks.sellers.mockReset(); mocks.sellers.mockResolvedValue([]); mocks.linkSale.mockReset(); mocks.linkSale.mockResolvedValue(null);
  mocks.list.mockReset(); mocks.createNfce.mockReset(); mocks.getNfe.mockReset(); mocks.nfeFile.mockReset(); mocks.printPdf.mockReset();
  mocks.cashCurrent.mockReset(); mocks.cashCurrent.mockResolvedValue(null); mocks.cashAttach.mockReset(); mocks.cashAttach.mockResolvedValue(undefined);
  mocks.nfeFile.mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" })); mocks.printPdf.mockResolvedValue(undefined);
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
  mocks.list.mockResolvedValue([product("p1", "Camiseta", "CAM-1", "7891234567895", 49.9), product("p2", "Boné", "BON-1", null, 30)]);
});
afterEach(cleanup);

/** The search box shows before the catalog arrives; a code typed then is "not in the catalog". */
async function catalogLoaded() {
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  await act(async () => { await mocks.list.mock.results.at(-1)?.value; });
}

async function scan(text: string) {
  await catalogLoaded();
  const box = await screen.findByLabelText(t.search.label);
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
}

describe("Quick sale page", () => {
  it("adds scanned and searched products, takes cash and issues the NFC-e", async () => {
    mocks.createNfce.mockResolvedValue({ type: "nfce", id: "n1", status: "queued" });
    mocks.getNfe.mockResolvedValue({ id: "n1", status: "authorized", number: 12, documentsReady: true, xMotivo: null });
    renderPage();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledWith("c1", expect.anything()));
    await scan("2*7891234567895");
    await scan("bon");
    expect(screen.getByTestId("pos-total").textContent).toBe("R$129.80");
    fireEvent.click(screen.getByRole("button", { name: t.cart.more.replace("{name}", "Boné") }));
    expect(screen.getByTestId("pos-total").textContent).toBe("R$159.80");
    fireEvent.change(screen.getByLabelText(new RegExp(t.received)), { target: { value: "20000" } });
    expect(screen.getByTestId("pos-change").textContent).toBe("Change: R$40.20");
    fireEvent.click(screen.getByRole("button", { name: /Issue NFC-e/ }));
    await waitFor(() => expect(mocks.createNfce).toHaveBeenCalledTimes(1));
    const [input, key] = mocks.createNfce.mock.calls[0];
    expect(input).toMatchObject({ companyId: "c1", payments: [{ tPag: "01", amount: 200 }], change: 40.2 });
    expect(input.items.map((i: { code: string; quantity: number }) => [i.code, i.quantity])).toEqual([["CAM-1", 2], ["BON-1", 2]]);
    expect(typeof key).toBe("string");
    const issued = within(await screen.findByTestId("pos-issued"));
    expect(issued.getByText("NFC-e 12 authorized.")).toBeTruthy();
    expect(issued.getByRole("button", { name: t.print })).toBeTruthy();
    expect(screen.getByTestId("pos-total").textContent).toBe("R$0.00");
  });

  it("ties the NFC-e to the open register, and still sells when that fails", async () => {
    const session = { id: "s1", companyId: "c1", operatorName: "Ana", openedAt: "2026-12-18T12:00:00Z", openingFloat: "100.00", totals: { openingFloat: "100.00", supplies: "0.00", withdrawals: "0.00", salesCash: "0.00", expectedCash: "100.00" }, sales: { sold: { count: 0, total: "0.00" } }, movements: [] };
    mocks.cashCurrent.mockResolvedValue(session);
    mocks.cashAttach.mockRejectedValue(new Error("down"));
    mocks.createNfce.mockResolvedValue({ type: "nfce", id: "n1", status: "queued" });
    mocks.getNfe.mockResolvedValue({ id: "n1", status: "authorized", number: 12, documentsReady: true, xMotivo: null });
    renderPage();
    expect(await screen.findByText(/Ana's register/)).toBeTruthy();
    await scan("CAM-1");
    fireEvent.click(screen.getByRole("button", { name: /Issue NFC-e/ }));
    await waitFor(() => expect(mocks.cashAttach).toHaveBeenCalledWith("c1", "s1", "n1"));
    expect(await screen.findByTestId("pos-issued")).toBeTruthy();
    await waitFor(() => expect(mocks.cashCurrent).toHaveBeenCalledTimes(2));
  });

  it("sells at the atacado price from the minimum quantity and shows the list price beside it", async () => {
    mocks.rules.mockResolvedValue([{ productId: "p1", wholesalePrice: "40", wholesaleMinQuantity: "3", promoPrice: null, promoStartsOn: null, promoEndsOn: null }]);
    mocks.createNfce.mockResolvedValue({ type: "nfce", id: "n1", status: "queued" });
    mocks.getNfe.mockResolvedValue({ id: "n1", status: "authorized", number: 12, documentsReady: true, xMotivo: null });
    renderPage();
    await waitFor(() => expect(mocks.rules).toHaveBeenCalledWith("c1", expect.anything()));
    await scan("3*CAM-1");
    const cart = await screen.findByRole("list", { name: t.cart.title });
    expect(within(cart).getByText(t.priceKind.wholesale)).toBeTruthy();
    expect(screen.getByTestId("pos-total").textContent).toBe("R$120.00");
    fireEvent.click(screen.getByRole("button", { name: /Issue NFC-e/ }));
    await waitFor(() => expect(mocks.createNfce).toHaveBeenCalled());
    expect(mocks.createNfce.mock.calls[0][0].items[0]).toMatchObject({ quantity: 3, unitPrice: 40 });
  });

  it("ties the sale to the chosen salesperson and remembers the choice on this computer", async () => {
    mocks.sellers.mockResolvedValue([
      { id: "v1", companyId: "c1", name: "Bruno", commissionPercent: "2.50", active: true, createdAt: "" },
      { id: "v2", companyId: "c1", name: "Carla", commissionPercent: "1.00", active: false, createdAt: "" },
    ]);
    mocks.linkSale.mockRejectedValue(new Error("down"));
    mocks.createNfce.mockResolvedValue({ type: "nfce", id: "n1", status: "queued" });
    mocks.getNfe.mockResolvedValue({ id: "n1", status: "authorized", number: 12, documentsReady: true, xMotivo: null });
    renderPage();
    const select = await screen.findByLabelText(t.seller);
    // An inactive salesperson is not offered.
    expect(within(select).queryByText("Carla")).toBeNull();
    fireEvent.change(select, { target: { value: "v1" } });
    expect(localStorage.getItem("rgnotas.pos.seller:c1")).toBe("v1");
    await scan("CAM-1");
    fireEvent.click(screen.getByRole("button", { name: /Issue NFC-e/ }));
    await waitFor(() => expect(mocks.linkSale).toHaveBeenCalledWith("c1", "v1", "n1"));
    // The sale stands even when the link fails.
    expect(await screen.findByTestId("pos-issued")).toBeTruthy();
  });

  it("says when a code is not in the catalog and blocks short cash", async () => {
    renderPage();
    await scan("0000000000000");
    expect(await screen.findByText(`No product with "0000000000000" in the catalog.`)).toBeTruthy();
    await scan("CAM-1");
    fireEvent.change(screen.getByLabelText(new RegExp(t.received)), { target: { value: "1000" } });
    expect(screen.getByText(t.receivedShort)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Issue NFC-e/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("sends a Pix sale for the exact total with F2", async () => {
    mocks.createNfce.mockResolvedValue({ type: "nfce", id: "n2", status: "processing" });
    mocks.getNfe.mockResolvedValue({ id: "n2", status: "processing", number: null, documentsReady: false, xMotivo: null });
    renderPage();
    await scan("CAM-1");
    fireEvent.click(screen.getByRole("radio", { name: "Pix" }));
    fireEvent.keyDown(window, { key: "F2" });
    await waitFor(() => expect(mocks.createNfce).toHaveBeenCalledTimes(1));
    expect(mocks.createNfce.mock.calls[0][0]).toMatchObject({ payments: [{ tPag: "17", amount: 49.9 }] });
    expect(mocks.createNfce.mock.calls[0][0]).not.toHaveProperty("change");
    expect(await screen.findByText(t.issued.waiting)).toBeTruthy();
  });

  it("shows the stock left of a tracked product in the search", async () => {
    mocks.list.mockResolvedValue([{ ...product("p1", "Camiseta", "CAM-1", null, 49.9), stockQuantity: 2, stockMin: 3 }, product("p2", "Calça", "CAL-1", null, 30)]);
    renderPage();
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    fireEvent.change(screen.getByRole("combobox", { name: t.search.label }), { target: { value: "ca" } });
    const results = within(await screen.findByRole("listbox"));
    expect(results.getByText("stock: 2").className).toContain("text-warn");
    expect(results.queryAllByText(/stock:/)).toHaveLength(1);
  });

  it("points to the catalog when there are no products", async () => {
    mocks.list.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(t.noProducts.title)).toBeTruthy();
  });

  it("keeps the issue button off while live notes are not open", async () => {
    mocks.auth = { fiscalEnvironment: "live", features: { nfeProduction: false } };
    renderPage();
    await scan("CAM-1");
    expect(screen.getByText(t.productionLocked)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Issue NFC-e/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("fills the document, name and e-mail from a saved customer", async () => {
    mocks.createNfce.mockResolvedValue({ type: "nfce", id: "n1", status: "queued" });
    mocks.getNfe.mockResolvedValue({ id: "n1", status: "authorized", number: 12, documentsReady: true, xMotivo: null });
    renderPage();
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    await scan("CAM-1");
    const picker = screen.getByRole("combobox", { name: new RegExp(t.customer) });
    fireEvent.focus(picker);
    fireEvent.change(picker, { target: { value: "maria" } });
    fireEvent.mouseDown(await screen.findByText("Maria da Silva"));
    expect(screen.getByTestId("pos-customer").textContent).toContain("Maria da Silva");
    expect((screen.getByLabelText(new RegExp(t.taxId)) as HTMLInputElement).value).toBe("529.982.247-25");
    fireEvent.click(screen.getByRole("button", { name: /^Issue/ }));
    await waitFor(() => expect(mocks.createNfce).toHaveBeenCalled());
    expect(mocks.createNfce.mock.calls[0][0].recipient).toEqual({ taxId: "52998224725", name: "Maria da Silva", email: "maria@example.com" });
  });

  it("adds one unit for each product the camera reads, and says when a code is not in the catalog", async () => {
    const reads = [[{ rawValue: "7891234567895", format: "ean_13" }], [{ rawValue: "4006381333931", format: "ean_13" }]];
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] })) } });
    (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector = class { async detect() { return reads.shift() ?? []; } };
    Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 });
    HTMLMediaElement.prototype.play = vi.fn(async () => undefined);
    try {
      renderPage();
      await catalogLoaded();
      fireEvent.click(await screen.findByRole("button", { name: messages.Barcode.open }));
      await waitFor(() => expect(screen.getByRole("status").textContent).toBe(t.search.notFound.replace("{term}", "4006381333931")), { timeout: 3000 });
      fireEvent.click(screen.getByRole("button", { name: messages.Barcode.finish }));
      expect(await screen.findByLabelText(t.cart.quantity.replace("{name}", "Camiseta"))).toBeTruthy();
    } finally {
      delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    }
  });

  async function sellOne() {
    mocks.createNfce.mockResolvedValue({ type: "nfce", id: "n1", status: "queued" });
    mocks.getNfe.mockResolvedValue({ id: "n1", status: "authorized", number: 12, documentsReady: true, xMotivo: null });
    renderPage();
    await scan("7891234567895");
    fireEvent.click(screen.getByRole("button", { name: /Issue NFC-e/ }));
    return within(await screen.findByTestId("pos-issued"));
  }

  it("prints the 80 mm receipt on the page instead of opening a new tab", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const issued = await sellOne();
    expect(mocks.printPdf).not.toHaveBeenCalled();
    fireEvent.click(issued.getByRole("button", { name: t.print }));
    await waitFor(() => expect(mocks.printPdf).toHaveBeenCalledTimes(1));
    expect(mocks.nfeFile).toHaveBeenCalledWith("n1", "pdf", "80mm");
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("opens the receipt in a new tab where the browser cannot print from the page", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const createObjectURL = vi.fn(() => "blob:receipt");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    mocks.printPdf.mockRejectedValue(new Error("no frame window"));
    const issued = await sellOne();
    fireEvent.click(issued.getByRole("button", { name: t.print }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("blob:receipt", "_blank", "noopener"));
    open.mockRestore();
  });

  it("with automatic printing on, prints each authorized sale once by itself", async () => {
    localStorage.setItem("rgnotas.pos.autoPrint", "1");
    await sellOne();
    await waitFor(() => expect(mocks.printPdf).toHaveBeenCalledTimes(1));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(mocks.printPdf).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("checkbox", { name: t.autoPrint }) as HTMLInputElement).checked).toBe(true);
  });

  it("remembers the automatic printing choice on this computer, off by default", async () => {
    await sellOne();
    const box = screen.getByRole("checkbox", { name: t.autoPrint }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(mocks.printPdf).not.toHaveBeenCalled();
    fireEvent.click(box);
    expect(localStorage.getItem("rgnotas.pos.autoPrint")).toBe("1");
    expect(box.checked).toBe(true);
  });
  it("sells on store credit only within the customer's limit", async () => {
    mocks.creditAccount.mockResolvedValue({ taxId: "52998224725", name: "Maria da Silva", limitCents: 6000, days: null, openCents: 2000, overdueCents: 0, availableCents: 4000, debts: [] });
    mocks.createNfce.mockResolvedValue({ type: "nfce", id: "n5", status: "processing" });
    mocks.getNfe.mockResolvedValue({ id: "n5", status: "processing", number: null, documentsReady: false, xMotivo: null });
    renderPage();
    await scan("CAM-1");
    fireEvent.click(screen.getByRole("radio", { name: messages.Nfe.form.paymentMeans["05"] }));
    expect(screen.getByTestId("pos-credit").textContent).toBe(t.credit.pick);
    fireEvent.change(screen.getByLabelText(new RegExp(t.taxId)), { target: { value: "52998224725" } });
    await waitFor(() => expect(mocks.creditAccount).toHaveBeenCalledWith("52998224725", expect.anything()));
    expect((await screen.findByTestId("pos-credit")).textContent).toContain("Goes over the limit by");
    expect((screen.getByRole("button", { name: /Issue NFC-e/ }) as HTMLButtonElement).disabled).toBe(true);
    mocks.creditAccount.mockResolvedValue({ taxId: "52998224725", name: "Maria da Silva", limitCents: 10000, days: null, openCents: 2000, overdueCents: 0, availableCents: 8000, debts: [] });
    fireEvent.change(screen.getByLabelText(new RegExp(t.taxId)), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(new RegExp(t.taxId)), { target: { value: "52998224725" } });
    await waitFor(() => expect(screen.getByTestId("pos-credit").textContent).toContain("Can buy on credit up to"));
    fireEvent.click(screen.getByRole("button", { name: /Issue NFC-e/ }));
    await waitFor(() => expect(mocks.createNfce).toHaveBeenCalledTimes(1));
    expect(mocks.createNfce.mock.calls[0][0]).toMatchObject({ recipient: { taxId: "52998224725" }, payments: [{ tPag: "05", amount: 49.9 }] });
  });

  it("does not sell on credit to a customer without a limit", async () => {
    mocks.creditAccount.mockResolvedValue(null);
    renderPage();
    await scan("CAM-1");
    fireEvent.click(screen.getByRole("radio", { name: messages.Nfe.form.paymentMeans["05"] }));
    fireEvent.change(screen.getByLabelText(new RegExp(t.taxId)), { target: { value: "52998224725" } });
    expect((await screen.findByText(t.credit.unknown))).toBeTruthy();
    expect((screen.getByRole("button", { name: /Issue NFC-e/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
