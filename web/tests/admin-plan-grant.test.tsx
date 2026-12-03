// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlanGrantButton } from "@/components/admin/plan-grant-button";
import { DeploymentConfigProvider } from "@/lib/deployment-config-context";
import { CLOUD_DEFAULT_CONFIG } from "@/lib/deployment-config";
import { ApiError } from "@/lib/api";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ grantPlan: vi.fn(), revokePlan: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { grantPlan: mocks.grantPlan, revokePlan: mocks.revokePlan },
}));

const t = messages.Admin.planGrant;
const fmt = createTranslator({ locale: "en", messages, namespace: "Admin.planGrant" });
const EMAIL = "ana@example.com";

function setup(opts: { billingEnabled?: boolean; complimentary?: { since: string; until: string | null } | null } = {}) {
  const onChanged = vi.fn();
  const view = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DeploymentConfigProvider config={{ ...CLOUD_DEFAULT_CONFIG, billingEnabled: opts.billingEnabled ?? true }}>
        <PlanGrantButton tenantId="t-1" email={EMAIL} complimentary={opts.complimentary ?? null} onChanged={onChanged} />
      </DeploymentConfigProvider>
    </NextIntlClientProvider>,
  );
  return { onChanged, ...view };
}
const reasonField = () => screen.getByLabelText(new RegExp(t.reason));
const review = () => fireEvent.click(screen.getByRole("button", { name: t.review }));

afterEach(() => { cleanup(); mocks.grantPlan.mockReset(); mocks.revokePlan.mockReset(); });

describe("PlanGrantButton", () => {
  it("não renderiza no self-hosted", () => {
    const { container } = setup({ billingEnabled: false });
    expect(container.innerHTML).toBe("");
  });

  it("dá o plano escolhido, sem data, depois de confirmar", async () => {
    mocks.grantPlan.mockResolvedValue({ tenantId: "t-1", plan: "escala", until: null, complimentary: true });
    const { onChanged } = setup();
    fireEvent.click(screen.getByRole("button", { name: t.title }));
    fireEvent.change(screen.getByLabelText(new RegExp(t.plan)), { target: { value: "escala" } });
    fireEvent.change(reasonField(), { target: { value: "Conta do dono" } });
    review();
    expect(screen.getByText(fmt("confirm", { plan: t.plans.escala, email: EMAIL }))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.submit }));
    await screen.findByText(fmt("success", { plan: t.plans.escala }));
    expect(mocks.grantPlan).toHaveBeenCalledWith("t-1", { planSlug: "escala", reason: "Conta do dono", until: null });
    expect(onChanged).toHaveBeenCalled();
  });

  it("exige motivo de 5 caracteres", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: t.title }));
    fireEvent.change(reasonField(), { target: { value: "abc" } });
    review();
    expect(screen.getByText(t.errorReason)).toBeTruthy();
    expect(mocks.grantPlan).not.toHaveBeenCalled();
  });

  it("envia a data final como fim do dia em Brasília", async () => {
    mocks.grantPlan.mockResolvedValue({ tenantId: "t-1", plan: "empresa", until: "x", complimentary: true });
    setup();
    fireEvent.click(screen.getByRole("button", { name: t.title }));
    fireEvent.change(screen.getByLabelText(new RegExp(t.until.replace(/[()]/g, "\\$&"))), { target: { value: "2099-01-31" } });
    fireEvent.change(reasonField(), { target: { value: "Parceiro contador" } });
    review();
    fireEvent.click(screen.getByRole("button", { name: t.submit }));
    await waitFor(() => expect(mocks.grantPlan).toHaveBeenCalledWith("t-1", { planSlug: "empresa", reason: "Parceiro contador", until: "2099-01-31T23:59:59-03:00" }));
  });

  it("mostra o erro da API traduzido quando a conta paga assinatura", async () => {
    mocks.grantPlan.mockRejectedValue(new ApiError(409, "pays", "SUBSCRIPTION_ACTIVE"));
    setup();
    fireEvent.click(screen.getByRole("button", { name: t.title }));
    fireEvent.change(reasonField(), { target: { value: "Conta do dono" } });
    review();
    fireEvent.click(screen.getByRole("button", { name: t.submit }));
    expect(await screen.findByText(messages.ApiErrors.subscription_active)).toBeTruthy();
  });

  it("com plano cedido, oferece encerrar e volta ao Grátis", async () => {
    mocks.revokePlan.mockResolvedValue({ tenantId: "t-1", plan: "free", until: null, complimentary: false });
    setup({ complimentary: { since: "2026-12-01T00:00:00Z", until: null } });
    expect(screen.getByRole("button", { name: t.changeButton })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.revokeTitle }));
    fireEvent.change(reasonField(), { target: { value: "Parceria encerrada" } });
    review();
    fireEvent.click(screen.getByRole("button", { name: t.submitRevoke }));
    await screen.findByText(t.successRevoke);
    expect(mocks.revokePlan).toHaveBeenCalledWith("t-1", { reason: "Parceria encerrada" });
  });
});
