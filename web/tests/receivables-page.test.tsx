// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReceivablesPage from "@/app/(dashboard)/app/receivables/page";
import type { Receivable, ReceivableList } from "@/lib/api";
import { noteHref, noteLabel } from "@/lib/receivables";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ list: vi.fn(), markPaid: vi.fn(), setRemind: vi.fn(), cancel: vi.fn(), success: vi.fn(), error: vi.fn(), canEdit: true }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  receivables: { list: mocks.list, markPaid: mocks.markPaid, setRemind: mocks.setRemind, cancel: mocks.cancel },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => mocks.canEdit, fiscalEnvironment: "test" }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));

const t = messages.Receivables;
const row = (over: Partial<Receivable> = {}): Receivable => ({
  id: "r1", companyId: "co", documentType: "nfe", documentId: "n1", documentNumber: "77", amountCents: 15000, dueDate: "2026-12-05",
  status: "open", paidAt: null, paidVia: null, customerName: "Maria Souza", customerEmail: "maria@example.com",
  pix: null, remind: false, lastReminderAt: null, createdAt: "2026-12-01T15:00:00Z", overdue: true, ...over,
});
const list = (items: Receivable[]): ReceivableList => ({
  items, total: items.length, today: "2026-12-10",
  summary: { open: { count: 2, cents: 20000 }, overdue: { count: 1, cents: 15000 }, dueSoon: { count: 1, cents: 5000 }, paidThisMonth: { count: 3, cents: 90000 } },
});
const table = () => within(screen.getByRole("table"));
const ready = () => screen.findByRole("table");
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><ReceivablesPage /></NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of [mocks.list, mocks.markPaid, mocks.setRemind, mocks.cancel, mocks.success, mocks.error]) mock.mockReset();
  mocks.canEdit = true;
  mocks.list.mockResolvedValue(list([row(), row({ id: "r2", documentType: "nfse", documentId: "s1", documentNumber: "12", dueDate: "2026-12-12", overdue: false, amountCents: 5000, customerName: null, customerEmail: null, pix: { brCode: "000201PIX", qrCodeImage: null, paymentLink: "https://pay.test/1", expiresAt: null } })]));
});
afterEach(cleanup);

describe("note helpers", () => {
  it("labels and links each kind of note", () => {
    expect(noteLabel({ documentType: "nfce", documentNumber: null })).toBe("NFC-e");
    expect(noteHref({ documentType: "nfse", documentId: "a" })).toBe("/app/invoices/a");
    expect(noteHref({ documentType: "nfce", documentId: "b" })).toBe("/app/nfe/b");
  });
});

describe("Receivables page", () => {
  it("shows the summary and the open receivables, with the overdue one flagged", async () => {
    renderPage();
    await ready();
    expect(table().getByText("NF-e 77")).toBeTruthy();
    expect(mocks.list).toHaveBeenCalledWith({ filter: "open", search: undefined, limit: 50, offset: 0 });
    expect(screen.getByText(t.summary.paidThisMonth)).toBeTruthy();
    expect(table().getByText(t.status.overdue)).toBeTruthy();
    expect(table().getByText(t.noCustomer)).toBeTruthy();
    expect(table().getByRole("link", { name: "NFS-e 12" }).getAttribute("href")).toBe("/app/invoices/s1");
  });

  it("switches tabs and searches", async () => {
    renderPage();
    await ready();
    fireEvent.click(screen.getByRole("tab", { name: t.tab.overdue }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith({ filter: "overdue", search: undefined, limit: 50, offset: 0 }));
    fireEvent.change(screen.getByLabelText(t.search.label), { target: { value: "Maria" } });
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith({ filter: "overdue", search: "Maria", limit: 50, offset: 0 }));
  });

  it("marks a receivable received on a past day", async () => {
    mocks.markPaid.mockResolvedValue(row({ status: "paid" }));
    renderPage();
    await ready();
    fireEvent.click(table().getByRole("button", { name: "Mark NF-e 77 as received" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(t.paidAt), { target: { value: "2026-12-08" } });
    fireEvent.click(within(dialog).getByRole("button", { name: t.confirmPaid }));
    await waitFor(() => expect(mocks.markPaid).toHaveBeenCalledWith("r1", "2026-12-08"));
    expect(mocks.success).toHaveBeenCalledWith(t.markedPaid);
  });

  it("sends today's payment without a date, and warns that the Pix is cancelled", async () => {
    mocks.markPaid.mockResolvedValue(row({ status: "paid" }));
    renderPage();
    await ready();
    fireEvent.click(table().getByRole("button", { name: "Mark NFS-e 12 as received" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(t.payPixWarning)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: t.confirmPaid }));
    await waitFor(() => expect(mocks.markPaid).toHaveBeenCalledWith("r2", undefined));
  });

  it("builds the WhatsApp reminder, with the Pix when there is one", async () => {
    renderPage();
    const overdue = (await ready(), table().getByRole("link", { name: "Remind the customer of NF-e 77 on WhatsApp" })) as HTMLAnchorElement;
    expect(decodeURIComponent(overdue.href)).toContain("was due on");
    const withPix = table().getByRole("link", { name: "Remind the customer of NFS-e 12 on WhatsApp" }) as HTMLAnchorElement;
    expect(decodeURIComponent(withPix.href)).toContain("000201PIX");
  });

  it("turns reminders on, only when there is an e-mail, and cancels", async () => {
    mocks.setRemind.mockResolvedValue(row({ remind: true }));
    renderPage();
    await ready();
    fireEvent.click(table().getByRole("button", { name: "Turn on the e-mail reminders of NF-e 77" }));
    await waitFor(() => expect(mocks.setRemind).toHaveBeenCalledWith("r1", true));
    expect((table().getByRole("button", { name: "Turn on the e-mail reminders of NFS-e 12" }) as HTMLButtonElement).disabled).toBe(true);
    mocks.cancel.mockResolvedValue(undefined);
    fireEvent.click(table().getByRole("button", { name: "Cancel the receivable of NF-e 77" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: t.confirmCancel }));
    await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith("r1"));
  });

  it("hides the actions from members who cannot issue", async () => {
    mocks.canEdit = false;
    renderPage();
    await ready();
    expect(table().queryByRole("button", { name: "Mark NF-e 77 as received" })).toBeNull();
  });

  it("shows the empty state of the tab", async () => {
    mocks.list.mockResolvedValue(list([]));
    renderPage();
    expect(await screen.findByText(t.empty.open)).toBeTruthy();
  });
});
