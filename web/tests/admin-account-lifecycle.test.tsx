// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDeletion } from "@/components/admin/account-deletion";
import { ViewAsCustomer } from "@/components/admin/view-as-customer";
import { ImpersonationBanner } from "@/components/dashboard/impersonation-banner";
import { ApiError } from "@/lib/api";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ impersonate: vi.fn(), deleteAccount: vi.fn(), logout: vi.fn(), assign: vi.fn() }));
vi.mock("@/lib/platform-admin", async (original) => ({
  ...(await original<typeof import("@/lib/platform-admin")>()),
  platformAdmin: { impersonate: mocks.impersonate, deleteAccount: mocks.deleteAccount },
}));
vi.mock("@/lib/api", async (original) => {
  const actual = await original<typeof import("@/lib/api")>();
  return { ...actual, auth: { ...actual.auth, logout: mocks.logout } };
});

const tv = messages.Admin.viewAs;
const td = messages.Admin.deletion;
const ti = messages.Impersonation;
const wrap = (node: React.ReactNode) =>
  render(<NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>);

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, assign: mocks.assign } });
});
afterEach(cleanup);

describe("Ver como o cliente", () => {
  it("asks for a reason, opens the customer's session and loads the dashboard", async () => {
    mocks.impersonate.mockResolvedValue({ expiresAt: "2030-01-01T00:30:00Z" });
    wrap(<ViewAsCustomer userId="u-1" tenantId="t-1" />);
    fireEvent.click(screen.getByRole("button", { name: tv.open }));
    const confirm = screen.getByRole("button", { name: tv.confirm }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(tv.reason), { target: { value: "  cliente relatou erro  " } });
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.assign).toHaveBeenCalledWith("/app"));
    expect(mocks.impersonate).toHaveBeenCalledWith("u-1", { tenantId: "t-1", reason: "cliente relatou erro" });
  });

  it("shows why it was refused", async () => {
    mocks.impersonate.mockRejectedValue(new ApiError(409, "x", "ERROR_CANNOT_IMPERSONATE_PLATFORM_ADMIN"));
    wrap(<ViewAsCustomer userId="u-1" tenantId="t-1" />);
    fireEvent.click(screen.getByRole("button", { name: tv.open }));
    fireEvent.change(screen.getByLabelText(tv.reason), { target: { value: "suporte técnico" } });
    fireEvent.click(screen.getByRole("button", { name: tv.confirm }));
    expect((await screen.findByRole("alert")).textContent).toBe(messages.ApiErrors.cannot_impersonate_platform_admin);
    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it("the banner says until when, and leaving signs out of the view and goes back to the customer in the admin", async () => {
    mocks.logout.mockResolvedValue(null);
    wrap(<ImpersonationBanner authUserId="u-1" impersonation={{ adminEmail: "admin@x.com", reason: "suporte", expiresAt: new Date(Date.now() + 600_000).toISOString() }} />);
    expect(screen.getByRole("status").textContent).toContain(ti.reason.replace("{reason}", "suporte"));
    fireEvent.click(screen.getByRole("button", { name: ti.exit }));
    await waitFor(() => expect(mocks.assign).toHaveBeenCalledWith("/app/admin/users/u-1"));
    expect(mocks.logout).toHaveBeenCalled();
  });

  it("when the time is up the banner goes back by itself", async () => {
    vi.useFakeTimers();
    try {
      wrap(<ImpersonationBanner authUserId="u-1" impersonation={{ adminEmail: "a", reason: "", expiresAt: new Date(Date.now() + 1_000).toISOString() }} />);
      vi.advanceTimersByTime(1_500);
      expect(mocks.assign).toHaveBeenCalledWith("/app/admin/users/u-1");
    } finally { vi.useRealTimers(); }
  });
});

describe("Excluir conta (LGPD)", () => {
  it("only deletes with a reason and the account's e-mail typed (any case)", async () => {
    mocks.deleteAccount.mockResolvedValue({ deletedAt: "2026-12-04T12:00:00Z" });
    const onDeleted = vi.fn();
    wrap(<AccountDeletion userId="u-1" email="ana@example.com" deletedAt={null} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByRole("button", { name: td.open }));
    const confirm = screen.getByRole("button", { name: td.confirm }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(td.reason), { target: { value: "pedido do titular" } });
    fireEvent.change(screen.getByLabelText(td.typeEmail.replace("{email}", "ana@example.com")), { target: { value: "ana@example.co" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(td.typeEmail.replace("{email}", "ana@example.com")), { target: { value: " ANA@example.com " } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(mocks.deleteAccount).toHaveBeenCalledWith("u-1", { reason: "pedido do titular", confirmEmail: "ANA@example.com" });
  });

  it("explains a refusal, and a deleted account only shows when", async () => {
    mocks.deleteAccount.mockRejectedValue(new ApiError(409, "x", "ERROR_ACTIVE_SUBSCRIPTION"));
    wrap(<AccountDeletion userId="u-1" email="ana@example.com" deletedAt={null} onDeleted={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: td.open }));
    fireEvent.change(screen.getByLabelText(td.reason), { target: { value: "pedido do titular" } });
    fireEvent.change(screen.getByLabelText(td.typeEmail.replace("{email}", "ana@example.com")), { target: { value: "ana@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: td.confirm }));
    expect((await screen.findByRole("alert")).textContent).toBe(messages.ApiErrors.active_subscription);
    cleanup();
    wrap(<AccountDeletion userId="u-1" email="x" deletedAt="2026-12-04T12:00:00Z" onDeleted={vi.fn()} />);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByRole("button", { name: td.open })).toBeNull();
  });
});
