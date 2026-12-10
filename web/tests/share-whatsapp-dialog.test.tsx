// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareWhatsAppDialog } from "@/components/invoices/share-whatsapp-dialog";
import { ApiError } from "@/lib/api";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ shareLink: vi.fn(), pixGet: vi.fn(), success: vi.fn(), error: vi.fn(), close: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), invoices: { shareLink: mocks.shareLink }, pixCharges: { get: mocks.pixGet } }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));

const t = messages.ShareWhatsApp;
const links = { page: "https://api.test/d/tok", pdf: "https://api.test/d/tok/pdf", xml: "https://api.test/d/tok/xml" };
const renderDialog = (customerName: string | null = "Maria da Silva") =>
  render(<NextIntlClientProvider locale="en" messages={messages}><ShareWhatsAppDialog invoiceId="n1" noteLabel="NF-e 12" customerName={customerName} open onClose={mocks.close} /></NextIntlClientProvider>);
const openLink = () => screen.getByRole("link", { name: t.open }) as HTMLAnchorElement;

beforeEach(() => { for (const mock of Object.values(mocks)) mock.mockReset(); mocks.shareLink.mockResolvedValue(links); mocks.pixGet.mockResolvedValue(null); });
afterEach(cleanup);

describe("Send by WhatsApp", () => {
  it("writes the message with the first name and the permanent links", async () => {
    renderDialog();
    await waitFor(() => expect(openLink()).toBeTruthy());
    expect(mocks.shareLink).toHaveBeenCalledWith("n1");
    const message = (screen.getByLabelText(t.messageLabel) as HTMLTextAreaElement).value;
    expect(message).toBe("Hello, Maria! Here is your NF-e 12.\n\nPDF: https://api.test/d/tok/pdf\nXML: https://api.test/d/tok/xml");
    expect(openLink().href).toBe(`https://wa.me/?text=${encodeURIComponent(message)}`);
    expect(openLink().target).toBe("_blank");
    expect(openLink().rel).toContain("noopener");
  });

  it("opens the chat of the number typed, and blocks an invalid number", async () => {
    renderDialog(null);
    await waitFor(() => expect(openLink()).toBeTruthy());
    expect((screen.getByLabelText(t.messageLabel) as HTMLTextAreaElement).value.startsWith("Hello! ")).toBe(true);
    fireEvent.change(screen.getByLabelText(new RegExp(t.phone)), { target: { value: "123" } });
    expect(screen.getByText(t.phoneInvalid)).toBeTruthy();
    expect(screen.queryByRole("link", { name: t.open })).toBeNull();
    fireEvent.change(screen.getByLabelText(new RegExp(t.phone)), { target: { value: "(62) 99999-0000" } });
    expect(openLink().href.startsWith("https://wa.me/5562999990000?text=")).toBe(true);
  });

  it("keeps the edits to the message in the link", async () => {
    renderDialog();
    await waitFor(() => expect(openLink()).toBeTruthy());
    fireEvent.change(screen.getByLabelText(t.messageLabel), { target: { value: "Oi! https://api.test/d/tok" } });
    expect(openLink().href).toBe(`https://wa.me/?text=${encodeURIComponent("Oi! https://api.test/d/tok")}`);
  });

  it("adds the payment link of an open Pix charge, and nothing for a paid one", async () => {
    mocks.pixGet.mockResolvedValue({ status: "open", pix: { brCode: "000201", paymentLink: "https://woovi.test/pay/1" } });
    renderDialog();
    await waitFor(() => expect(openLink()).toBeTruthy());
    expect((screen.getByLabelText(t.messageLabel) as HTMLTextAreaElement).value.endsWith("\n\nPay by Pix: https://woovi.test/pay/1")).toBe(true);
    cleanup();
    mocks.pixGet.mockRejectedValue(new ApiError(403, "x", "PERMISSION_DENIED"));
    renderDialog();
    await waitFor(() => expect(openLink()).toBeTruthy());
    expect((screen.getByLabelText(t.messageLabel) as HTMLTextAreaElement).value).not.toContain("Pix");
  });

  it("explains a cancelled note and offers nothing to send", async () => {
    mocks.shareLink.mockRejectedValue(new ApiError(409, "x", "INVOICE_CANCELLED_NO_LINK"));
    renderDialog();
    expect(await screen.findByText(messages.ApiErrors.invoice_cancelled_no_link)).toBeTruthy();
    expect(screen.queryByRole("link", { name: t.open })).toBeNull();
    expect((screen.getByRole("button", { name: t.copy }) as HTMLButtonElement).disabled).toBe(true);
  });
});
