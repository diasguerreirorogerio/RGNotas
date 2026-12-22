// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PayablesPage from "@/app/(dashboard)/app/payables/page";
import type { Payable, PayableList } from "@/lib/api";
import { amountCents, parseAmount } from "@/lib/payables";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({
  companies: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  importNotes: vi.fn(),
  markPaid: vi.fn(),
  reopen: vi.fn(),
  cancel: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  canEdit: true,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    can: (p: string) => p === "nfe.documents.view" || mocks.canEdit,
    fiscalEnvironment: "test",
  }),
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: mocks.success, error: mocks.error }),
}));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  collectAll: async () => mocks.companies(),
  payables: {
    list: mocks.list,
    create: mocks.create,
    importFromPurchaseNotes: mocks.importNotes,
    markPaid: mocks.markPaid,
    reopen: mocks.reopen,
    cancel: mocks.cancel,
  },
}));

const t = messages.Payables;
const row = (over: Partial<Payable> = {}): Payable => ({
  id: "p1",
  companyId: "c1",
  purchaseNoteId: "n1",
  installment: "001",
  supplierTaxId: "11222333000181",
  supplierName: "Atacado Bom",
  description: "NF-e 123",
  dueDate: "2020-01-10",
  amount: "150.00",
  status: "open",
  paidAt: null,
  createdAt: "2020-01-01T12:00:00Z",
  ...over,
});
const list = (items: Payable[]): PayableList => ({
  items,
  summary: {
    overdue: { count: 1, total: "150.00" },
    nextSevenDays: { count: 0, total: "0.00" },
    open: { count: 2, total: "1150.50" },
  },
});
const renderPage = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <PayablesPage />
    </NextIntlClientProvider>,
  );
const table = () => within(screen.getByRole("table"));

beforeEach(() => {
  for (const mock of [
    mocks.companies,
    mocks.list,
    mocks.create,
    mocks.importNotes,
    mocks.markPaid,
    mocks.reopen,
    mocks.cancel,
    mocks.success,
    mocks.error,
  ])
    mock.mockReset();
  mocks.canEdit = true;
  mocks.companies.mockResolvedValue([
    { id: "c1", legalName: "Acme Ltda", tradeName: "Acme" },
  ]);
  mocks.list.mockResolvedValue(
    list([
      row(),
      row({
        id: "p2",
        purchaseNoteId: null,
        installment: null,
        description: null,
        supplierName: "Aluguel",
        dueDate: "2999-01-10",
        amount: "1000.50",
      }),
    ]),
  );
});
afterEach(cleanup);

describe("amount helpers", () => {
  it("reads Brazilian and plain amounts and turns the API text into cents", () => {
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("R$ 12")).toBe(12);
    expect(parseAmount("12.5")).toBe(12.5);
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("1,234")).toBeNull();
    expect(amountCents("1150.50")).toBe(115050);
    expect(amountCents("0.29")).toBe(29);
  });
});

describe("Contas a pagar page", () => {
  it("shows the summary and the open bills, with the overdue one flagged", async () => {
    renderPage();
    await screen.findByRole("table");
    expect(mocks.list).toHaveBeenCalledWith("c1", "open", expect.anything());
    expect(screen.getAllByText(t.summary.overdue).length).toBeGreaterThan(0);
    expect(table().getByText("Atacado Bom")).toBeTruthy();
    expect(table().getByText("NF-e 123 · installment 001")).toBeTruthy();
    expect(table().getByText(t.status.overdue)).toBeTruthy();
    expect(table().getByText(t.status.open)).toBeTruthy();
  });

  it("marks a bill as paid and loads again", async () => {
    mocks.markPaid.mockResolvedValue(row({ status: "paid" }));
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Mark the bill from Atacado Bom as paid",
      })[0],
    );
    await waitFor(() =>
      expect(mocks.markPaid).toHaveBeenCalledWith("c1", "p1"),
    );
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith(t.paidDone));
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });

  it("imports the installments of the purchase notes", async () => {
    mocks.importNotes.mockResolvedValue({ notesRead: 3, created: 2 });
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: t.import.action }));
    await waitFor(() =>
      expect(mocks.success).toHaveBeenCalledWith(
        "2 new installments from 3 notes read.",
      ),
    );
    expect(mocks.importNotes).toHaveBeenCalledWith("c1");
  });

  it("adds a bill by hand and refuses one without an amount", async () => {
    mocks.create.mockResolvedValue(row());
    renderPage();
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: t.form.open }));
    const form = within(screen.getByRole("form", { name: t.form.title }));
    fireEvent.change(form.getByLabelText(t.form.supplier), {
      target: { value: "Energia" },
    });
    fireEvent.change(form.getByLabelText(t.form.dueDate), {
      target: { value: "2027-01-15" },
    });
    fireEvent.click(form.getByRole("button", { name: t.form.save }));
    expect(await form.findByRole("alert")).toBeTruthy();
    expect(mocks.create).not.toHaveBeenCalled();
    fireEvent.change(form.getByLabelText(t.form.amount), {
      target: { value: "89,90" },
    });
    fireEvent.click(form.getByRole("button", { name: t.form.save }));
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith("c1", {
        supplierName: "Energia",
        description: undefined,
        dueDate: "2027-01-15",
        amount: 89.9,
      }),
    );
  });

  it("shows no actions to who can only look", async () => {
    mocks.canEdit = false;
    renderPage();
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: t.import.action })).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "Mark the bill from Atacado Bom as paid",
      }),
    ).toBeNull();
  });
});
