// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminPlansPage from "@/app/(dashboard)/app/admin/plans/page";
import { DeploymentConfigProvider } from "@/lib/deployment-config-context";
import { CLOUD_DEFAULT_CONFIG } from "@/lib/deployment-config";
import type { PlatformPlan } from "@/lib/platform-admin";
import messages from "@/messages/pt.json";

const mocks = vi.hoisted(() => ({ plans: vi.fn(), updatePlan: vi.fn(), createPlan: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: mocks,
}));

const t = createTranslator({ locale: "pt", messages, namespace: "AdminPlans" });
const plan = (over: Partial<PlatformPlan>): PlatformPlan => ({
  slug: "solo", name: "Solo", description: "", monthlyPriceCents: 5990, annualMonthlyCents: 4190, annualDiscountPercent: 30,
  allowance: 100, maxActiveCompanies: 999999, dailyLimit: null, supportTier: "email", sellable: true, visibility: "public",
  featured: false, sortOrder: 10, priceVersion: 1, subscribers: { total: 3, paying: 2, complimentary: 1 }, ...over,
});

function setup(billingEnabled = true) {
  return render(
    <NextIntlClientProvider locale="pt" messages={messages}>
      <DeploymentConfigProvider config={{ ...CLOUD_DEFAULT_CONFIG, billingEnabled }}>
        <AdminPlansPage />
      </DeploymentConfigProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mocks.plans.mockResolvedValue([plan({}), plan({ slug: "contador", name: "Contador", visibility: "unlisted", subscribers: { total: 0, paying: 0, complimentary: 0 } })]);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Admin → Planos", () => {
  it("lists the plans with prices, discount, subscribers and the sale link", async () => {
    setup();
    const solo = await screen.findByTestId("plan-solo");
    expect(solo.textContent).toMatch(/R\$\s59,90/);
    expect(solo.textContent).toContain("−30%");
    expect(solo.textContent).toContain(t("subscribers", { total: 3, paying: 2, complimentary: 1 }));
    expect(screen.getByTestId("plan-contador").textContent).toContain("/app/billing?plan=contador");
  });

  it("a price change on a plan with subscribers asks first, then sends only the prices", async () => {
    mocks.updatePlan.mockResolvedValue({ plan: plan({ monthlyPriceCents: 6990 }), stripe: "updated" });
    setup();
    fireEvent.click(within(await screen.findByTestId("plan-solo")).getByRole("button", { name: t("edit") }));
    fireEvent.change(screen.getByLabelText(new RegExp(t("fields.monthly"))), { target: { value: "69,90" } });
    fireEvent.click(screen.getByRole("button", { name: t("save") }));
    expect(screen.getByRole("alert").textContent).toBe(t("confirmPrice", { total: 3, paying: 2 }));
    expect(mocks.updatePlan).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t("confirmSave") }));
    await waitFor(() => expect(mocks.updatePlan).toHaveBeenCalledWith("solo", { monthlyPriceCents: 6990 }));
    expect(await screen.findByText(`${t("saved", { name: "Solo" })} ${t("stripe.updated")}`)).toBeTruthy();
  });

  it("takes a plan off sale in one click", async () => {
    mocks.updatePlan.mockResolvedValue({ plan: plan({ sellable: false }), stripe: "not_for_sale" });
    setup();
    fireEvent.click(within(await screen.findByTestId("plan-solo")).getByRole("button", { name: t("takeOffSale") }));
    await waitFor(() => expect(mocks.updatePlan).toHaveBeenCalledWith("solo", { sellable: false }));
  });

  it("shows the API error when the last plan cannot leave the price list", async () => {
    const { ApiError } = await import("@/lib/api");
    mocks.updatePlan.mockRejectedValue(new ApiError(409, "last", "PLAN_LAST_ON_SALE"));
    setup();
    fireEvent.click(within(await screen.findByTestId("plan-solo")).getByRole("button", { name: t("takeOffSale") }));
    expect(await screen.findByText(messages.ApiErrors.plan_last_on_sale)).toBeTruthy();
  });

  it("says billing is off on a self-hosted install", () => {
    setup(false);
    expect(screen.getByText(t("billingDisabled"))).toBeTruthy();
    expect(mocks.plans).not.toHaveBeenCalled();
  });
});
