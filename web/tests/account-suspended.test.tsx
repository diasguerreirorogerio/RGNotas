// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/pt.json";
import { AccountSuspended } from "@/components/dashboard/account-suspended";

const logout = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ logout }) }));
vi.mock("@/lib/support-contacts-context", () => ({ useSupportContacts: () => ({ email: "suporte@example.com", whatsappUrl: null }) }));

const t = messages.Session;

function show(kind?: "admin" | "nonpayment") {
  render(<NextIntlClientProvider locale="pt" messages={messages}><AccountSuspended kind={kind} /></NextIntlClientProvider>);
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Suspended account screen", () => {
  it("suspended by the platform team: contact support, no payment button", () => {
    show();
    expect(screen.getByRole("heading", { name: t.suspendedTitle })).toBeTruthy();
    expect(screen.getByRole("link", { name: t.suspendedEmail }).getAttribute("href")).toBe("mailto:suporte@example.com");
    expect(screen.queryByRole("link", { name: t.unpaidPay })).toBeNull();
  });

  it("suspended for an unpaid plan: pay on the billing page", () => {
    show("nonpayment");
    expect(screen.getByRole("heading", { name: t.unpaidTitle })).toBeTruthy();
    expect(screen.getByText(t.unpaidBody)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.unpaidPay }).getAttribute("href")).toBe("/app/billing");
    fireEvent.click(screen.getByRole("button", { name: t.suspendedLogout }));
    expect(logout).toHaveBeenCalledOnce();
  });
});
