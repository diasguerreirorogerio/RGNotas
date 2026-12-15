// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import EmailsPage from "@/app/(dashboard)/app/admin/emails/page";
import { ResendReceiptButton, canResendReceipt } from "@/components/admin/resend-receipt-button";
import { ApiError } from "@/lib/api";
import type { PlatformEmail } from "@/lib/platform-admin";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ emails: vi.fn(), resendReceipt: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { emails: mocks.emails, resendReceipt: mocks.resendReceipt },
}));

const te = messages.Admin.emails;
const td = messages.Admin.detail;

const ROWS: PlatformEmail[] = [
  { emailId: "e-1", kind: "notice", recipient: "ana@example.com", subject: "Recibo de pagamento", status: "sent", attempts: 1, error: null, createdAt: "2026-12-15T10:00:00Z", updatedAt: "2026-12-15T10:00:05Z" },
  { emailId: "e-2", kind: "otp", recipient: "bia@example.com", subject: null, status: "failed", attempts: 5, error: "SMTP 550", createdAt: "2026-12-15T09:00:00Z", updatedAt: "2026-12-15T09:30:00Z" },
];

function renderUi(ui: React.ReactElement) {
  return render(<NextIntlClientProvider locale="en" messages={messages}>{ui}</NextIntlClientProvider>);
}
afterEach(() => { cleanup(); mocks.emails.mockReset(); mocks.resendReceipt.mockReset(); });

describe("Admin → E-mails", () => {
  it("lists the e-mails with status, attempts and error; hides login code subjects", async () => {
    mocks.emails.mockResolvedValue(ROWS);
    renderUi(<EmailsPage />);
    await screen.findAllByText("ana@example.com");
    expect(screen.getAllByText("Recibo de pagamento").length).toBeGreaterThan(0);
    expect(screen.getAllByText(te.noSubject).length).toBeGreaterThan(0);
    expect(screen.getAllByText(te.status.sent).length).toBeGreaterThan(0);
    expect(screen.getAllByText("SMTP 550").length).toBeGreaterThan(0);
    expect(mocks.emails).toHaveBeenCalledWith({ q: undefined, status: undefined, limit: 200 }, expect.any(AbortSignal));
  });

  it("filters by status and search", async () => {
    mocks.emails.mockResolvedValue([]);
    renderUi(<EmailsPage />);
    await screen.findByText(messages.Admin.common.empty);
    fireEvent.change(screen.getByLabelText(te.statusFilter), { target: { value: "failed" } });
    await waitFor(() => expect(mocks.emails).toHaveBeenLastCalledWith({ q: undefined, status: "failed", limit: 200 }, expect.any(AbortSignal)));
    fireEvent.change(screen.getByLabelText(te.search), { target: { value: " ana@ " } });
    await waitFor(() => expect(mocks.emails).toHaveBeenLastCalledWith({ q: "ana@", status: "failed", limit: 200 }, expect.any(AbortSignal)));
  });
});

describe("Reenviar recibo", () => {
  it("is offered only for paid plan payments outside the card", () => {
    expect(canResendReceipt({ kind: "plan", provider: "efi", status: "paid" })).toBe(true);
    expect(canResendReceipt({ kind: "plan", provider: "stripe", status: "paid" })).toBe(false);
    expect(canResendReceipt({ kind: "credits", provider: "efi", status: "paid" })).toBe(false);
    expect(canResendReceipt({ kind: "plan", provider: "woovi", status: "pending" })).toBe(false);
  });

  it("asks a reason, sends and shows where it went", async () => {
    mocks.resendReceipt.mockResolvedValue({ paymentId: "p-1", sentTo: ["ana@example.com"] });
    renderUi(<ResendReceiptButton tenantId="t-1" paymentId="p-1" />);
    fireEvent.click(screen.getByRole("button", { name: td.resendReceipt }));
    fireEvent.click(screen.getByRole("button", { name: td.resendReceiptConfirm }));
    expect(await screen.findByText(td.resendReceiptReasonError)).toBeTruthy();
    expect(mocks.resendReceipt).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(td.resendReceiptReason, { exact: false }), { target: { value: "  cliente não recebeu  " } });
    fireEvent.click(screen.getByRole("button", { name: td.resendReceiptConfirm }));
    expect(await screen.findByText("Receipt sent to ana@example.com.")).toBeTruthy();
    expect(mocks.resendReceipt).toHaveBeenCalledWith("t-1", "p-1", { reason: "cliente não recebeu" });
  });

  it("explains why the API refused", async () => {
    mocks.resendReceipt.mockImplementation(() => Promise.reject(new ApiError(409, "no recipient", "RECEIPT_NO_RECIPIENT")));
    renderUi(<ResendReceiptButton tenantId="t-1" paymentId="p-1" />);
    fireEvent.click(screen.getByRole("button", { name: td.resendReceipt }));
    fireEvent.change(screen.getByLabelText(td.resendReceiptReason, { exact: false }), { target: { value: "cliente pediu" } });
    fireEvent.click(screen.getByRole("button", { name: td.resendReceiptConfirm }));
    expect(await screen.findByText(messages.ApiErrors.receipt_no_recipient)).toBeTruthy();
  });
});
