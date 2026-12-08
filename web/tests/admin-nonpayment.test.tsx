// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminNonpaymentPage from "@/app/(dashboard)/app/admin/nonpayment/page";
import { ApiError } from "@/lib/api";
import { CLOUD_DEFAULT_CONFIG } from "@/lib/deployment-config";
import { DeploymentConfigProvider } from "@/lib/deployment-config-context";
import type { PlatformNonpayment, PlatformNonpaymentAccount } from "@/lib/platform-admin";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ list: vi.fn(), hold: vi.fn(), resend: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { nonpayment: mocks.list, holdNonpayment: mocks.hold, resendNonpayment: mocks.resend },
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const t = messages.Admin.nonpayment;
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function account(over: Partial<PlatformNonpaymentAccount> = {}): PlatformNonpaymentAccount {
  return {
    tenantId: "t1", userId: "u1", email: "dono@x.test", plan: "empresa", planName: "Empresa",
    paidUntil: "2026-11-20T15:00:00.000Z", daysLate: 18, stage: "warning", suspendDate: "2026-12-10",
    suspendedAt: null, holdUntil: null, amountCents: 9900, ...over,
  };
}
function list(accounts: PlatformNonpaymentAccount[]): PlatformNonpayment {
  return { graceDays: 3, suspendDays: 15, accounts, totalAmountCents: accounts.reduce((s, a) => s + (a.amountCents ?? 0), 0), truncated: false };
}
const setup = (billingEnabled = true) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="America/Sao_Paulo">
      <DeploymentConfigProvider config={{ ...CLOUD_DEFAULT_CONFIG, billingEnabled }}>
        <AdminNonpaymentPage />
      </DeploymentConfigProvider>
    </NextIntlClientProvider>,
  );

describe("Admin → Nonpayment", () => {
  it("lists the accounts behind with stage, days late, amount and suspension date", async () => {
    mocks.list.mockResolvedValue(list([account(), account({ tenantId: "t2", userId: "u2", email: "b@x.test", stage: "suspended", suspendDate: null, suspendedAt: "2026-12-01T12:00:00.000Z", amountCents: null })]));
    setup();
    expect((await screen.findByRole("link", { name: "dono@x.test" })).getAttribute("href")).toBe("/app/admin/users/u1");
    expect(screen.getByText(t.stage.warning)).toBeTruthy();
    expect(screen.getByText(t.stage.suspended)).toBeTruthy();
    expect(screen.getAllByText(/18 days late/)).toHaveLength(2);
    expect(screen.getByText(/Suspension on/)).toBeTruthy();
    expect(screen.getByText(/Suspended on/)).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText("3-day grace after the due date; the account is suspended 15 days later.")).toBeTruthy();
  });

  it("gives more days with a reason and reloads the list", async () => {
    mocks.list.mockResolvedValue(list([account({ stage: "suspended" })]));
    mocks.hold.mockResolvedValue({ tenantId: "t1", holdUntil: "2026-12-18", reactivated: true });
    setup();
    fireEvent.click(await screen.findByRole("button", { name: t.holdButton }));
    fireEvent.click(screen.getByRole("button", { name: t.holdSubmit }));
    expect(await screen.findByText(t.errorReason)).toBeTruthy();
    expect(mocks.hold).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(new RegExp(t.days)), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(new RegExp(t.reason)), { target: { value: "Pagamento combinado por telefone" } });
    fireEvent.click(screen.getByRole("button", { name: t.holdSubmit }));
    await waitFor(() => expect(mocks.hold).toHaveBeenCalledWith("t1", { days: 10, reason: "Pagamento combinado por telefone" }));
    expect((await screen.findByRole("status")).textContent).toContain("The account was reactivated.");
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  });

  it("refuses more days than the limit", async () => {
    mocks.list.mockResolvedValue(list([account()]));
    setup();
    fireEvent.click(await screen.findByRole("button", { name: t.holdButton }));
    fireEvent.change(screen.getByLabelText(new RegExp(t.days)), { target: { value: "61" } });
    fireEvent.change(screen.getByLabelText(new RegExp(t.reason)), { target: { value: "Motivo qualquer" } });
    fireEvent.click(screen.getByRole("button", { name: t.holdSubmit }));
    expect(await screen.findByText("Choose from 1 to 60 days.")).toBeTruthy();
    expect(mocks.hold).not.toHaveBeenCalled();
  });

  it("resends the notice and shows the API refusal", async () => {
    mocks.list.mockResolvedValue(list([account()]));
    mocks.resend.mockRejectedValueOnce(new ApiError(409, "recent", "NONPAYMENT_RECENTLY_SENT"));
    setup();
    fireEvent.click(await screen.findByRole("button", { name: t.resendButton }));
    fireEvent.change(screen.getByLabelText(new RegExp(t.reason)), { target: { value: "Cliente pediu o link" } });
    fireEvent.click(screen.getByRole("button", { name: t.resendSubmit }));
    expect(await screen.findByText(messages.ApiErrors.nonpayment_recently_sent)).toBeTruthy();
    mocks.resend.mockResolvedValueOnce({ tenantId: "t1", sent: true });
    fireEvent.click(screen.getByRole("button", { name: t.resendSubmit }));
    expect((await screen.findByRole("status")).textContent).toBe("Notice sent again to dono@x.test.");
  });

  it("says billing is off in a self-hosted installation without calling the API", () => {
    setup(false);
    expect(screen.getByText(t.billingOff)).toBeTruthy();
    expect(mocks.list).not.toHaveBeenCalled();
  });
});
