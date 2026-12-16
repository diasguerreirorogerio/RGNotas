// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RefundPaymentButton, canRefundPayment } from "@/components/admin/refund-payment-button";
import { ApiError } from "@/lib/api";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ refundPayment: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { refundPayment: mocks.refundPayment },
}));

const td = messages.Admin.detail;

function renderUi(ui: React.ReactElement) {
  return render(<NextIntlClientProvider locale="en" messages={messages}>{ui}</NextIntlClientProvider>);
}
afterEach(() => { cleanup(); mocks.refundPayment.mockReset(); });

const result = { paymentId: "p-1", provider: "efi", amountCents: 990, refund: "processing", unitsRevoked: 7, unitsUnrecovered: 3, planEnded: false, contractCancelled: null };

function open(payment: { kind: string; provider: string }, onDone = vi.fn()) {
  renderUi(<RefundPaymentButton tenantId="t-1" payment={{ id: "p-1", amount: "R$ 9.90", ...payment }} onDone={onDone} />);
  fireEvent.click(screen.getByRole("button", { name: td.refund }));
  return onDone;
}

describe("Admin → account → refund a Pix payment", () => {
  it("offers the refund only for paid Pix payments", () => {
    expect(canRefundPayment({ provider: "efi", status: "paid" })).toBe(true);
    expect(canRefundPayment({ provider: "woovi", status: "paid" })).toBe(true);
    expect(canRefundPayment({ provider: "pix_key", status: "paid" })).toBe(true);
    expect(canRefundPayment({ provider: "stripe", status: "paid" })).toBe(false);
    expect(canRefundPayment({ provider: "efi", status: "refunded" })).toBe(false);
    expect(canRefundPayment({ provider: "efi", status: "pending" })).toBe(false);
  });

  it("asks a reason, refunds notes and says what left the balance; reloads on close", async () => {
    mocks.refundPayment.mockResolvedValue(result);
    const onDone = open({ kind: "avulso", provider: "efi" });
    expect(screen.queryByLabelText(td.refundEndPlan)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: td.refundConfirm }));
    expect(await screen.findByText(td.refundReasonError)).toBeTruthy();
    expect(mocks.refundPayment).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(td.refundReason, { exact: false }), { target: { value: "  cliente desistiu  " } });
    fireEvent.click(screen.getByRole("button", { name: td.refundConfirm }));
    expect(await screen.findByText("Refund of R$ 9.90 requested. The money is on its way to the payer.")).toBeTruthy();
    expect(screen.getByText("Notes taken out of the balance: 7.")).toBeTruthy();
    expect(screen.getByText("Notes already used, which could not be taken back: 3.")).toBeTruthy();
    expect(mocks.refundPayment).toHaveBeenCalledWith("t-1", "p-1", { reason: "cliente desistiu", endPlan: false });
    fireEvent.click(screen.getAllByRole("button", { name: td.refundClose }).at(-1)!);
    expect(onDone).toHaveBeenCalled();
  });

  it("can end the plan of a refunded plan payment", async () => {
    mocks.refundPayment.mockResolvedValue({ ...result, refund: "done", planEnded: true, contractCancelled: false });
    open({ kind: "plan", provider: "woovi" });
    fireEvent.click(screen.getByLabelText(td.refundEndPlan));
    fireEvent.change(screen.getByLabelText(td.refundReason, { exact: false }), { target: { value: "cobrado em dobro" } });
    fireEvent.click(screen.getByRole("button", { name: td.refundConfirm }));
    expect(await screen.findByText(td.refundDonePlanEnded)).toBeTruthy();
    expect(screen.getByText(td.refundDoneContract)).toBeTruthy();
    expect(mocks.refundPayment).toHaveBeenCalledWith("t-1", "p-1", { reason: "cobrado em dobro", endPlan: true });
  });

  it("explains a static Pix is returned in the bank first", async () => {
    mocks.refundPayment.mockResolvedValue({ ...result, refund: "manual" });
    open({ kind: "avulso", provider: "pix_key" });
    expect(screen.getByText(td.refundDescriptionManual)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(td.refundReason, { exact: false }), { target: { value: "devolvido no banco" } });
    fireEvent.click(screen.getByRole("button", { name: td.refundConfirmManual }));
    expect(await screen.findByText("Refund of R$ 9.90 recorded.")).toBeTruthy();
  });

  it("explains why the API refused", async () => {
    mocks.refundPayment.mockImplementation(() => Promise.reject(new ApiError(502, "rejected", "PIX_REFUND_REJECTED")));
    open({ kind: "avulso", provider: "efi" });
    fireEvent.change(screen.getByLabelText(td.refundReason, { exact: false }), { target: { value: "cliente pediu" } });
    fireEvent.click(screen.getByRole("button", { name: td.refundConfirm }));
    expect(await screen.findByText(messages.ApiErrors.pix_refund_rejected)).toBeTruthy();
  });
});
