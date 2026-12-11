// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PixChargeDialog, parseAmountCents } from "@/components/invoices/pix-charge-dialog";
import { ApiError, type PixCharge } from "@/lib/api";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ get: vi.fn(), create: vi.fn(), cancel: vi.fn(), register: vi.fn(), markPaid: vi.fn(), success: vi.fn(), error: vi.fn(), close: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  pixCharges: { get: mocks.get, create: mocks.create, cancel: mocks.cancel },
  receivables: { create: mocks.register, markPaid: mocks.markPaid },
}));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));
vi.mock("qrcode", () => ({ default: { toDataURL: () => Promise.resolve("data:image/png;base64,QR") } }));

const t = messages.PixCharge;
const charge = (over: Partial<PixCharge> = {}): PixCharge => ({
  id: "c1", documentType: "nfe", documentId: "n1", documentNumber: "77", amountCents: 15000, dueDate: "2026-12-13",
  status: "open", paidAt: null, paidVia: null, customerName: "Maria Souza", customerEmail: "maria@example.com",
  pix: { brCode: "00020101021226PIXCODE", qrCodeImage: null, paymentLink: "https://woovi.test/pay/1", expiresAt: null },
  remind: false, lastReminderAt: null, createdAt: "2026-12-10T15:00:00Z", ...over,
});
const renderDialog = (email: string | null = "maria@example.com") =>
  render(<NextIntlClientProvider locale="en" messages={messages}><PixChargeDialog invoiceId="n1" noteLabel="NF-e 77" totalCents={15000} customerName="Maria Souza" customerEmail={email} open onClose={mocks.close} /></NextIntlClientProvider>);

beforeEach(() => { for (const mock of Object.values(mocks)) mock.mockReset(); mocks.get.mockResolvedValue(null); });
afterEach(cleanup);

describe("parseAmountCents", () => {
  it("reads Brazilian and plain amounts", () => {
    expect(parseAmountCents("1.234,56")).toBe(123456);
    expect(parseAmountCents("R$ 12")).toBe(1200);
    expect(parseAmountCents("12.5")).toBe(1250);
    expect(parseAmountCents("0")).toBeNull();
    expect(parseAmountCents("abc")).toBeNull();
  });
});

describe("Charge by Pix", () => {
  it("creates a charge for the total, e-mailing the customer, and shows the QR Code and the code", async () => {
    mocks.create.mockResolvedValue({ charge: charge(), created: true, emailQueued: true });
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: t.create }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith("n1", { dueDays: 3, email: "maria@example.com" }));
    expect(await screen.findByAltText(t.qrAlt)).toBeTruthy();
    expect((screen.getByLabelText(t.copyPaste) as HTMLTextAreaElement).value).toBe("00020101021226PIXCODE");
    expect(mocks.success).toHaveBeenCalledWith(t.createdAndSent);
    const whatsapp = screen.getByRole("link", { name: t.whatsapp }) as HTMLAnchorElement;
    expect(decodeURIComponent(whatsapp.href)).toContain("https://woovi.test/pay/1");
    expect(decodeURIComponent(whatsapp.href)).toContain("00020101021226PIXCODE");
  });

  it("sends a smaller amount and another due date, and blocks an amount above the total", async () => {
    mocks.create.mockResolvedValue({ charge: charge({ amountCents: 5000 }), created: true, emailQueued: false });
    renderDialog(null);
    const amount = await screen.findByLabelText(new RegExp(t.amount));
    fireEvent.change(amount, { target: { value: "151,00" } });
    expect(screen.getByText(t.amountInvalid)).toBeTruthy();
    expect((screen.getByRole("button", { name: t.create }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(amount, { target: { value: "50,00" } });
    fireEvent.change(screen.getByLabelText(t.dueDays), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: t.create }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith("n1", { dueDays: 7, amountCents: 5000 }));
  });

  it("points to Settings when the Woovi account is not connected", async () => {
    mocks.create.mockRejectedValue(new ApiError(409, "x", "PIX_ACCOUNT_MISSING"));
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: t.create }));
    expect(await screen.findByRole("link", { name: t.accountMissingLink })).toBeTruthy();
  });

  it("shows a paid charge after refreshing, and cancels an open one", async () => {
    mocks.get.mockResolvedValueOnce(charge()).mockResolvedValueOnce(charge({ status: "paid", paidAt: "2026-12-11T13:00:00Z" }));
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(t.refresh) }));
    expect(await screen.findByText(t.status.paid)).toBeTruthy();
    expect(mocks.get).toHaveBeenLastCalledWith("n1", true);
    expect(mocks.success).toHaveBeenCalledWith(t.paidToast);
    cleanup();
    mocks.get.mockResolvedValue(charge());
    mocks.cancel.mockResolvedValue(undefined);
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: t.cancel }));
    await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith("n1"));
    expect(await screen.findByRole("button", { name: t.create })).toBeTruthy();
  });

  it("records a receivable without Pix, with e-mail reminders, and marks it received", async () => {
    mocks.register.mockResolvedValue({ charge: charge({ pix: null, remind: true }), created: true, emailQueued: false });
    mocks.markPaid.mockResolvedValue({ ...charge({ pix: null, status: "paid", paidVia: "manual", paidAt: "2026-12-10T15:00:00Z" }), companyId: "co", overdue: false });
    renderDialog();
    fireEvent.click(await screen.findByLabelText(t.remind));
    fireEvent.click(screen.getByRole("button", { name: t.registerWithoutPix }));
    await waitFor(() => expect(mocks.register).toHaveBeenCalledWith("n1", { dueDays: 3, remind: true }));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(await screen.findByText(t.noPixInfo)).toBeTruthy();
    expect(screen.getByText(t.remindOn)).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.copy })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.markPaid }));
    await waitFor(() => expect(mocks.markPaid).toHaveBeenCalledWith("c1"));
    expect(await screen.findByText(t.paidManualInfo.replace("{date}", "Dec 10, 2026"))).toBeTruthy();
  });

  it("keeps reminders off when the note has no customer e-mail", async () => {
    renderDialog(null);
    const remind = (await screen.findByLabelText(t.remind)) as HTMLInputElement;
    expect(remind.disabled).toBe(true);
    expect(screen.getByText(t.remindNeedsEmail)).toBeTruthy();
  });
});
