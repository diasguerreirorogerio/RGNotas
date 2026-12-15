// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoPaymentMethodBanner } from "@/components/admin/no-payment-method-banner";
import messages from "@/messages/pt.json";

const mocks = vi.hoisted(() => ({ plan: vi.fn() }));
vi.mock("@/lib/api", async (original) => {
  const actual = await original<typeof import("@/lib/api")>();
  return { ...actual, billing: { ...actual.billing, plan: mocks.plan } };
});

beforeEach(() => mocks.plan.mockReset());
afterEach(cleanup);
const show = (key: unknown = 1) => render(<NextIntlClientProvider locale="pt" messages={messages}><NoPaymentMethodBanner refreshKey={key} /></NextIntlClientProvider>);

describe("NoPaymentMethodBanner", () => {
  it("warns when the checkout offers no way to pay", async () => {
    mocks.plan.mockResolvedValue({ paymentMethods: { pix: false, card: false, pix_key: false } });
    show();
    expect((await screen.findByTestId("no-payment-method")).textContent).toContain("Nenhuma forma de pagamento está ligada");
  });

  it("stays silent when one way is on", async () => {
    mocks.plan.mockResolvedValue({ paymentMethods: { pix: false, card: false, pix_key: true } });
    const { container } = show();
    await vi.waitFor(() => expect(mocks.plan).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("reads again when the settings change", async () => {
    mocks.plan.mockResolvedValueOnce({ paymentMethods: { pix: false, card: false, pix_key: false } });
    const view = show(1);
    await screen.findByTestId("no-payment-method");
    mocks.plan.mockResolvedValueOnce({ paymentMethods: { pix: true, card: false, pix_key: false } });
    view.rerender(<NextIntlClientProvider locale="pt" messages={messages}><NoPaymentMethodBanner refreshKey={2} /></NextIntlClientProvider>);
    await vi.waitFor(() => expect(screen.queryByTestId("no-payment-method")).toBeNull());
  });
});
