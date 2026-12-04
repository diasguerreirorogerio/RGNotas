// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import BillingPage from "@/app/(dashboard)/app/billing/page";
import { PlansProvider } from "@/components/pricing/plans-context";
import { ToastProvider } from "@/components/ui/toast";
import { DEFAULT_PLANS } from "@/lib/plans-catalog";
import messages from "@/messages/en.json";

const hoisted = vi.hoisted(() => ({ env: "test" as "test" | "live" }));

vi.mock("next/navigation", () => ({ usePathname: () => "/app/billing", useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, tenantId: "t1", fiscalEnvironment: hoisted.env }) }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  billing: {
    plan: vi.fn(async () => ({
      paymentMethods: { pix: false, card: false, pix_key: true },
      slug: "free", name: "Free", monthlyPriceCents: 0,
      subscription: { status: "active", paidUntil: null, cancelAtPeriodEnd: false, scheduledPlan: null, blocked: false, stripePortalAvailable: false, stripeSubscription: false, pixSubscription: null, complimentary: false, complimentaryUntil: null },
      usage: { creditsUsed: 0, creditsReserved: 0, creditsRemaining: 0, monthlyAllowance: 0, dailyUsage: 0, dailyLimit: null, activeCompanies: 0, maxActiveCompanies: 1, periodStart: "", periodEnd: "", avulsoBalance: 0 },
    })),
    renewal: vi.fn(async () => null),
    payments: vi.fn(async () => []),
  },
}));

const t = messages.Billing;
const setup = () => render(
  <NextIntlClientProvider locale="en" messages={messages}>
    <ToastProvider><PlansProvider plans={DEFAULT_PLANS}><BillingPage /></PlansProvider></ToastProvider>
  </NextIntlClientProvider>,
);

afterEach(() => { cleanup(); hoisted.env = "test"; });

describe("Billing page and the fiscal environment", () => {
  it("lets the account buy plans and notes with the dashboard in Teste, warning that the payment is real", async () => {
    setup();
    const choose = await screen.findAllByRole("button", { name: t.choose });
    expect(choose.length).toBeGreaterThan(0);
    for (const button of choose) expect(button.hasAttribute("disabled")).toBe(false);
    expect(screen.getByText(t.testRealPayment)).toBeTruthy();
  });

  it("shows no test warning in Produção", async () => {
    hoisted.env = "live";
    setup();
    await screen.findAllByRole("button", { name: t.choose });
    expect(screen.queryByText(t.testRealPayment)).toBeNull();
  });
});
