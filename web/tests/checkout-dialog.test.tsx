// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pt from "@/messages/pt.json";

const purchase = vi.fn();
const plan = vi.fn();
const companiesList = vi.fn();
const paymentStatus = vi.fn();
const couponPreview = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, companies: { ...actual.companies, list: (...args: unknown[]) => companiesList(...args) }, billing: { ...actual.billing, purchase: (...args: unknown[]) => purchase(...args), plan: (...args: unknown[]) => plan(...args), paymentStatus: (...args: unknown[]) => paymentStatus(...args), couponPreview: (...args: unknown[]) => couponPreview(...args) } };
});

import { CheckoutDialog, type CheckoutTarget } from "@/components/billing/checkout-dialog";
import { ApiError } from "@/lib/api";

const open = (target: CheckoutTarget, redirect = vi.fn(), extra: { onPaid?: () => void; pollMs?: number; onError?: (c: unknown) => void; resume?: { brCode: string | null; paymentLinkUrl: string }; methods?: { pix: boolean; card: boolean; pix_key: boolean; pix_monthly?: boolean } } = {}) =>
  render(
    <NextIntlClientProvider locale="pt" messages={pt}>
      <CheckoutDialog target={target} onClose={() => {}} onError={() => {}} redirect={redirect} {...extra} />
    </NextIntlClientProvider>
  );

/** Presses "Continuar" once the form accepts it (the buyer is prefilled from the first company). */
const proceed = async () => {
  await waitFor(() => expect((screen.getByText("Continuar").closest("button") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByText("Continuar"));
};

describe("CheckoutDialog", () => {
  beforeEach(() => { companiesList.mockReset(); companiesList.mockResolvedValue({ items: [{ legalName: "Escritório Silva Ltda", taxId: "11222333000181" }] }); purchase.mockReset(); plan.mockReset(); paymentStatus.mockReset(); paymentStatus.mockResolvedValue({ id: "pay-1", status: "pending" }); plan.mockResolvedValue({ slug: "free", usage: { avulsoBalance: 0 } }); });
  afterEach(cleanup);

  it("says the card starts at R$ 0,50 on a cheaper plan", async () => {
    open({ kind: "plan", slug: "solo", cycle: "monthly", amountCents: 1 }, vi.fn(), { methods: { pix: true, card: true, pix_key: false } });
    expect(screen.getByTestId("card-too-low").textContent).toContain("R$ 0,50");
    cleanup();
    open({ kind: "plan", slug: "solo", cycle: "monthly", amountCents: 5990 }, vi.fn(), { methods: { pix: true, card: true, pix_key: false } });
    expect(screen.queryByTestId("card-too-low")).toBeNull();
  });

  it("says so when no way to pay is on, keeping Continuar off", async () => {
    open({ kind: "plan", slug: "solo", cycle: "annual" }, vi.fn(), { methods: { pix: false, card: false, pix_key: false } });
    expect(screen.getByTestId("no-payment-method").textContent).toContain("não há forma de pagamento");
    expect((screen.getByText("Continuar").closest("button") as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    open({ kind: "plan", slug: "solo", cycle: "annual" }, vi.fn(), { methods: { pix: true, card: false, pix_key: false } });
    expect(screen.queryByTestId("no-payment-method")).toBeNull();
  });

  it("monthly plan: hides Pix when only Efí charges it, keeping it for the annual plan", async () => {
    open({ kind: "plan", slug: "solo", cycle: "monthly" }, vi.fn(), { methods: { pix: true, card: true, pix_key: false, pix_monthly: false } });
    expect(screen.queryByRole("radio", { name: /^Pix/ })).toBeNull();
    expect(screen.getByTestId("pix-monthly-off").textContent).toContain("plano anual");
    cleanup();
    open({ kind: "plan", slug: "solo", cycle: "annual" }, vi.fn(), { methods: { pix: true, card: true, pix_key: false, pix_monthly: false } });
    expect(screen.queryByTestId("pix-monthly-off")).toBeNull();
    expect(screen.getAllByRole("radio").length).toBe(2);
  });

  it("avulso: shows units x R$ 0,99 and sends a Pix purchase with an idempotency key", async () => {
    purchase.mockResolvedValue({ method: "pix", brCode: "000201BR", qrCodeImage: "data:image/png;base64,AAA", paymentLinkUrl: "https://woovi.test/p", expiresAt: "2026-11-06T00:00:00Z" });
    open({ kind: "avulso", units: 10 });
    expect(screen.getByText("R$ 9,90")).toBeTruthy();
    await proceed();
    await waitFor(() => expect(screen.getByTestId("pix-result")).toBeTruthy());
    expect(purchase).toHaveBeenCalledWith({ kind: "avulso", units: 10, method: "pix", customer: { name: "Escritório Silva Ltda", taxID: "11222333000181" } }, expect.any(String));
    expect((await screen.findByAltText("Pix QR Code")).getAttribute("src")).toMatch(/^data:image\//);
    expect(screen.getByText("Copiar código Pix")).toBeTruthy();
  });

  it("avulso Pix: asks for the buyer document when there is no company to prefill, and sends what was typed", async () => {
    companiesList.mockResolvedValue({ items: [] });
    purchase.mockResolvedValue({ method: "pix", brCode: "BR", qrCodeImage: null, paymentLinkUrl: "https://woovi.test/p", expiresAt: null });
    open({ kind: "avulso", units: 10 });
    const button = screen.getByText("Continuar").closest("button") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/A nota fiscal dos créditos sai em nome de quem pagar/)).toBeTruthy();
    const [name, taxId] = screen.getAllByRole("textbox");
    fireEvent.change(name, { target: { value: "Ana Souza" } });
    fireEvent.change(taxId, { target: { value: "52998224725" } });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(purchase).toHaveBeenCalled());
    expect(purchase.mock.calls[0][0]).toMatchObject({ kind: "avulso", method: "pix", customer: { name: "Ana Souza", taxID: "52998224725" } });
  });

  it("card: redirects to the provider url", async () => {
    purchase.mockResolvedValue({ method: "card", url: "https://checkout.stripe.test/s" });
    const redirect = vi.fn();
    open({ kind: "avulso", units: 5 }, redirect);
    fireEvent.click(screen.getByTestId("method-card"));
    await proceed();
    await waitFor(() => expect(redirect).toHaveBeenCalledWith("https://checkout.stripe.test/s"));
    expect(purchase).toHaveBeenCalledWith({ kind: "avulso", units: 5, method: "card", customer: undefined }, expect.any(String));
  });

  it("annual plan shows the year's total and needs no payer data", async () => {
    purchase.mockResolvedValue({ method: "pix", brCode: "BR", qrCodeImage: null, paymentLinkUrl: "https://woovi.test/p", expiresAt: null });
    open({ kind: "plan", slug: "solo", cycle: "annual" });
    expect(screen.getByText(/R\$ 502,80/)).toBeTruthy();
    expect(screen.queryByText("CPF ou CNPJ")).toBeNull();
    await proceed();
    await waitFor(() => expect(purchase).toHaveBeenCalled());
    expect(purchase.mock.calls[0][0]).toMatchObject({ kind: "plan", planSlug: "solo", cycle: "annual", method: "pix" });
  });

  it("monthly Pix collects just the payer basics (name, document, e-mail, phone) before it can continue", async () => {
    purchase.mockResolvedValue({ method: "pix", brCode: "000201EMV", qrCodeImage: null, paymentLinkUrl: "https://woovi.test/auth", expiresAt: null });
    open({ kind: "plan", slug: "equipe", cycle: "monthly" });
    const go = screen.getByText("Continuar").closest("button")!;
    expect(go.disabled).toBe(true);
    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fill("Nome completo ou razão social", "Ana Souza");
    fill("CPF ou CNPJ", "123.456.789-09");
    expect(go.disabled).toBe(true);
    expect(go.disabled).toBe(true);
    fill("E-mail", "ana@x.com");
    fill("Telefone com DDD", "(11) 99999-9999");
    expect(screen.queryByLabelText("CEP")).toBeNull();
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(() => expect(purchase).toHaveBeenCalled());
    expect(purchase.mock.calls[0][0]).toMatchObject({
      method: "pix",
      customer: {
        name: "Ana Souza",
        taxID: "12345678909",
        email: "ana@x.com",
        phone: "5511999999999",
      },
    });
  });

  it("formats the document and the phone while the payer types", () => {
    open({ kind: "plan", slug: "equipe", cycle: "monthly" });
    const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
    fireEvent.change(input("CPF ou CNPJ"), { target: { value: "12345678909" } });
    expect(input("CPF ou CNPJ").value).toBe("123.456.789-09");
    fireEvent.change(input("CPF ou CNPJ"), { target: { value: "12345678000195" } });
    expect(input("CPF ou CNPJ").value).toBe("12.345.678/0001-95");
    fireEvent.change(input("Telefone com DDD"), { target: { value: "11999999999" } });
    expect(input("Telefone com DDD").value).toBe("(11) 99999-9999");
    expect(input("Telefone com DDD").getAttribute("inputmode")).toBe("tel");
    expect(input("E-mail").getAttribute("type")).toBe("email");
    expect(input("E-mail").getAttribute("autocomplete")).toBe("email");
  });

  it("card and annual Pix never ask for the payer", () => {
    open({ kind: "plan", slug: "equipe", cycle: "monthly" });
    fireEvent.click(screen.getByTestId("method-card"));
    expect(screen.queryByLabelText("CEP")).toBeNull();
    expect(screen.queryByLabelText("E-mail")).toBeNull();
  });

  it("asks Pix or card as two clear choices, Pix selected first", () => {
    open({ kind: "avulso", units: 5 });
    expect(screen.getByTestId("method-pix").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("method-card").getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("Aprova na hora. O código vale por 24 horas.")).toBeTruthy();
    expect(screen.getByText("Pagamento seguro no cartão.")).toBeTruthy();
  });

  it("builds the QR code from the brCode even when Woovi only sends a hosted image url, and shows the countdown", async () => {
    purchase.mockResolvedValue({ method: "pix", brCode: "00020126580014BR.GOV.BCB.PIX0136abc", qrCodeImage: "https://api.woovi.test/qr/1.png", paymentLinkUrl: "https://woovi.test/p", expiresAt: new Date(Date.now() + 90 * 60_000 - 30_000).toISOString() });
    open({ kind: "avulso", units: 3 });
    await proceed();
    expect((await screen.findByAltText("Pix QR Code")).getAttribute("src")).toMatch(/^data:image\//);
    expect(screen.getByText(/Expira em 01:29:/)).toBeTruthy();
    expect(screen.getByText("Aguardando o pagamento…")).toBeTruthy();
  });

  const pixResult = (extra: Record<string, unknown> = {}) => ({ method: "pix", brCode: "BR", qrCodeImage: null, paymentLinkUrl: "https://woovi.test/p", expiresAt: null, paymentId: "pay-1", ...extra });

  it("detects the payment by itself: the status turns paid, the dialog says confirmed and the page refreshes", async () => {
    purchase.mockResolvedValue(pixResult());
    paymentStatus.mockResolvedValueOnce({ id: "pay-1", status: "pending" }).mockResolvedValue({ id: "pay-1", status: "paid" });
    const onPaid = vi.fn();
    open({ kind: "avulso", units: 10 }, vi.fn(), { onPaid, pollMs: 5 });
    await proceed();
    expect(await screen.findByText("Pagamento confirmado")).toBeTruthy();
    expect(screen.getByText("Suas 10 notas avulsas já estão no saldo.")).toBeTruthy();
    expect(paymentStatus).toHaveBeenCalledWith("pay-1", expect.anything());
    expect(onPaid).toHaveBeenCalledTimes(1);
  });

  it("confirms a plan purchase the same way", async () => {
    purchase.mockResolvedValue(pixResult());
    paymentStatus.mockResolvedValue({ id: "pay-1", status: "paid" });
    open({ kind: "plan", slug: "equipe", cycle: "annual" }, vi.fn(), { pollMs: 5 });
    await proceed();
    expect(await screen.findByText("Pagamento confirmado")).toBeTruthy();
    expect(screen.getByText("Seu plano Equipe está ativo.")).toBeTruthy();
  });

  it("an expired charge says so and offers a new Pix, which asks for a fresh purchase", async () => {
    purchase.mockResolvedValue(pixResult());
    paymentStatus.mockResolvedValue({ id: "pay-1", status: "expired" });
    open({ kind: "avulso", units: 5 }, vi.fn(), { pollMs: 5 });
    await proceed();
    expect(await screen.findByText("Este código expirou. Gere outro para pagar.")).toBeTruthy();
    const firstKey = purchase.mock.calls[0][1];
    fireEvent.click(screen.getByText("Gerar novo Pix"));
    expect(screen.getByText("Continuar")).toBeTruthy();
    purchase.mockResolvedValue(pixResult({ paymentId: "pay-2" }));
    paymentStatus.mockResolvedValue({ id: "pay-2", status: "pending" });
    await proceed();
    await waitFor(() => expect(purchase).toHaveBeenCalledTimes(2));
    expect(purchase.mock.calls[1][1]).not.toBe(firstKey);
    expect(await screen.findByText("Aguardando o pagamento…")).toBeTruthy();
  });

  it("a refused payment says it was not completed", async () => {
    purchase.mockResolvedValue(pixResult());
    paymentStatus.mockResolvedValue({ id: "pay-1", status: "failed" });
    open({ kind: "avulso", units: 5 }, vi.fn(), { pollMs: 5 });
    await proceed();
    expect(await screen.findByText("Este pagamento não foi concluído. Gere um novo Pix.")).toBeTruthy();
  });

  it("a 401 while waiting tells the person to sign in again instead of hanging, and stops asking", async () => {
    purchase.mockResolvedValue(pixResult());
    paymentStatus.mockRejectedValue(new ApiError(401, "Unauthorized"));
    open({ kind: "avulso", units: 5 }, vi.fn(), { pollMs: 5 });
    await proceed();
    expect((await screen.findByRole("alert")).textContent).toContain("Sua sessão expirou");
    expect(screen.queryByText("Gerar novo Pix")).toBeNull();
    const calls = paymentStatus.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(paymentStatus.mock.calls.length).toBe(calls);
  });

  it("keeps waiting through a failed poll", async () => {
    purchase.mockResolvedValue(pixResult());
    paymentStatus.mockRejectedValueOnce(new ApiError(502, "bad gateway")).mockResolvedValue({ id: "pay-1", status: "paid" });
    open({ kind: "avulso", units: 5 }, vi.fn(), { pollMs: 5 });
    await proceed();
    expect(await screen.findByText("Pagamento confirmado")).toBeTruthy();
  });

  it("asks again at once when the person comes back to the tab", async () => {
    purchase.mockResolvedValue(pixResult());
    paymentStatus.mockResolvedValue({ id: "pay-1", status: "pending" });
    // A long interval: only the focus event can reach the API again soon.
    open({ kind: "avulso", units: 5 }, vi.fn(), { pollMs: 60_000 });
    await proceed();
    await waitFor(() => expect(paymentStatus).toHaveBeenCalledTimes(1));
    paymentStatus.mockResolvedValue({ id: "pay-1", status: "paid" });
    fireEvent(window, new Event("focus"));
    expect(await screen.findByText("Pagamento confirmado")).toBeTruthy();
  });

  it("stops asking when the dialog goes away", async () => {
    purchase.mockResolvedValue(pixResult());
    const view = open({ kind: "avulso", units: 5 }, vi.fn(), { pollMs: 5 });
    await proceed();
    await waitFor(() => expect(paymentStatus.mock.calls.length).toBeGreaterThan(1));
    view.unmount();
    const calls = paymentStatus.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(paymentStatus.mock.calls.length).toBe(calls);
  });

  it("keeps the dialog and the typed data when the provider rejects the request, showing its reason", async () => {
    purchase.mockRejectedValueOnce(new ApiError(400, "Woovi: taxID inválido", "ERROR_PIX_PROVIDER_ERROR"));
    const onError = vi.fn();
    open({ kind: "avulso", units: 5 }, vi.fn(), { onError });
    await proceed();
    expect((await screen.findByRole("alert")).textContent).toContain(pt.ApiErrors.pix_provider_error);
    expect(onError).not.toHaveBeenCalled();
    // Still on the form: the choices are there and the button works again for a retry.
    expect(screen.getByTestId("method-pix")).toBeTruthy();
    purchase.mockResolvedValueOnce({ method: "pix", brCode: "BR", qrCodeImage: null, paymentLinkUrl: "https://woovi.test/p", expiresAt: null });
    await proceed();
    await waitFor(() => expect(screen.getByTestId("pix-result")).toBeTruthy());
  });

  it("hands server failures (5xx) to the page toast instead of the inline message", async () => {
    purchase.mockRejectedValueOnce(new ApiError(502, "Upstream service unavailable"));
    const onError = vi.fn();
    open({ kind: "avulso", units: 5 }, vi.fn(), { onError });
    await proceed();
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
  });

  it("resumes a Pix that is waiting: shows its QR again with no new purchase, and follows that payment", async () => {
    const onPaid = vi.fn();
    open({ kind: "plan", slug: "equipe", cycle: "monthly" }, vi.fn(), { resume: { brCode: "000201EMV", paymentLinkUrl: "https://woovi.test/p", paymentId: "contract-1" }, onPaid, pollMs: 5 });
    expect((await screen.findByAltText("Pix QR Code")).getAttribute("src")).toMatch(/^data:image\//);
    expect(purchase).not.toHaveBeenCalled();
    expect(screen.queryByText("Continuar")).toBeNull();
    // The payer approves in the bank app.
    paymentStatus.mockResolvedValue({ id: "contract-1", status: "paid" });
    expect(await screen.findByText("Pagamento confirmado")).toBeTruthy();
    expect(paymentStatus).toHaveBeenCalledWith("contract-1", expect.anything());
    expect(onPaid).toHaveBeenCalledTimes(1);
  });

  describe("static Pix to the platform key (pix_key)", () => {
    const methods = { pix: true, card: true, pix_key: true };

    it("is a third choice only when offered, with no payer form", async () => {
      open({ kind: "plan", slug: "solo", cycle: "monthly" }, vi.fn(), { methods });
      expect(screen.getByTestId("method-pix_key")).toBeTruthy();
      fireEvent.click(screen.getByTestId("method-pix_key"));
      expect(screen.queryByText("Nome completo ou razão social")).toBeNull();
      cleanup();
      open({ kind: "avulso", units: 5 });
      expect(screen.queryByTestId("method-pix_key")).toBeNull();
    });

    it("hides what the server does not offer", () => {
      open({ kind: "avulso", units: 5 }, vi.fn(), { methods: { pix: false, card: false, pix_key: true } });
      expect(screen.getByTestId("method-pix_key").getAttribute("aria-checked")).toBe("true");
      expect(screen.queryByTestId("method-pix")).toBeNull();
      expect(screen.queryByTestId("method-card")).toBeNull();
    });

    it("shows the QR with the exact amount, explains the check and has no countdown or link", async () => {
      purchase.mockResolvedValue({ method: "pix", brCode: "00020126330014br.gov.bcb.pix", qrCodeImage: null, paymentLinkUrl: "", expiresAt: new Date(Date.now() + 3 * 86_400_000).toISOString(), paymentId: "pk-1", static: true, txid: "ABC", amountCents: 989 });
      open({ kind: "avulso", units: 10 }, vi.fn(), { methods: { pix: false, card: false, pix_key: true } });
      await proceed();
      await screen.findByTestId("pix-static-note");
      expect(purchase).toHaveBeenCalledWith({ kind: "avulso", units: 10, method: "pix_key", customer: undefined }, expect.any(String));
      expect(screen.getByText("R$ 9,89")).toBeTruthy();
      expect(screen.getByTestId("pix-static-note").textContent).toContain("R$ 0,01");
      expect(screen.getByText("Aguardando a conferência do pagamento…")).toBeTruthy();
      expect(screen.queryByText(/Expira em/)).toBeNull();
      expect(screen.queryByText("Abrir link de pagamento")).toBeNull();
    });
  });

  it("coupon: checks it, shows the new total and sends it with the annual purchase", async () => {
    couponPreview.mockReset();
    couponPreview.mockResolvedValue({ code: "BEMVINDO", description: null, percentOff: 10, amountOffCents: null, priceCents: 50280, discountCents: 5028, totalCents: 45252 });
    purchase.mockResolvedValue({ method: "pix", brCode: "BR", qrCodeImage: null, paymentLinkUrl: "https://woovi.test/p", expiresAt: null });
    open({ kind: "plan", slug: "solo", cycle: "annual", amountCents: 50280 });
    fireEvent.click(screen.getByText("Tenho um cupom"));
    fireEvent.change(screen.getByLabelText("Cupom de desconto"), { target: { value: "bemvindo" } });
    fireEvent.click(screen.getByText("Aplicar"));
    await waitFor(() => expect(screen.getByText("R$ 452,52")).toBeTruthy());
    expect(couponPreview).toHaveBeenCalledWith("BEMVINDO", "solo", "annual", "pix");
    expect(screen.getByText(/Cupom BEMVINDO/)).toBeTruthy();
    await proceed();
    await waitFor(() => expect(purchase).toHaveBeenCalled());
    expect(purchase.mock.calls[0][0]).toMatchObject({ kind: "plan", cycle: "annual", method: "pix", couponCode: "BEMVINDO" });
  });

  it("coupon: not offered on an automatic monthly charge, and an invalid code says why", async () => {
    couponPreview.mockReset();
    couponPreview.mockRejectedValue(new ApiError(404, "Coupon not found", "COUPON_NOT_FOUND"));
    open({ kind: "plan", slug: "solo", cycle: "monthly" }, vi.fn(), { methods: { pix: true, card: true, pix_key: true } });
    fireEvent.click(screen.getByText("Tenho um cupom"));
    expect((screen.getByLabelText("Cupom de desconto") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText("Cupom vale no plano anual ou no Pix na chave.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("method-pix_key"));
    const input = screen.getByLabelText("Cupom de desconto") as HTMLInputElement;
    expect(input.disabled).toBe(false);
    fireEvent.change(input, { target: { value: "NADA" } });
    fireEvent.click(screen.getByText("Aplicar"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(couponPreview).toHaveBeenCalledWith("NADA", "solo", "monthly", "pix_key");
  });
});
