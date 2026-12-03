// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RenewalNotice, renewalState } from "@/components/billing/renewal-notice";
import type { RenewalInfo } from "@/lib/api";
import messages from "@/messages/en.json";

vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));

const t = messages.Billing.renewal;
// 2026-12-20 12:00 in São Paulo.
const DUE = "2026-12-20T15:00:00.000Z";
const info = (over: Partial<RenewalInfo> = {}): RenewalInfo => ({
  planSlug: "solo", cycle: "monthly", dueDate: DUE, amountCents: 4_987, method: "pix_key", graceDays: 7, renewable: true, ...over,
});
const at = (iso: string) => new Date(iso).getTime();

afterEach(() => cleanup());

describe("renewalState", () => {
  it("follows the São Paulo calendar: upcoming, today, late until the grace ends", () => {
    expect(renewalState(info(), at("2026-12-01T15:00:00Z"))).toBeNull();
    expect(renewalState(info(), at("2026-12-17T15:00:00Z"))).toMatchObject({ kind: "upcoming", days: 3 });
    expect(renewalState(info(), at("2026-12-20T02:00:00Z"))).toMatchObject({ kind: "upcoming", days: 1 });
    expect(renewalState(info(), at("2026-12-20T20:00:00Z"))).toMatchObject({ kind: "today" });
    expect(renewalState(info(), at("2026-12-22T15:00:00Z"))).toMatchObject({ kind: "late" });
    expect(renewalState(info(), at("2026-12-28T15:00:00Z"))).toBeNull();
  });
});

describe("RenewalNotice", () => {
  function show(i: RenewalInfo, now: string, canPay = true) {
    const onPay = vi.fn();
    render(<NextIntlClientProvider locale="en" messages={messages}><RenewalNotice info={i} state={renewalState(i, at(now))!} canPay={canPay} onPay={onPay} /></NextIntlClientProvider>);
    return { onPay };
  }

  it("a plan paid by hand: amount, date, PDF and the pay button", () => {
    const { onPay } = show(info(), "2026-12-17T15:00:00Z");
    expect(screen.getByTestId("renewal-notice").textContent).toContain("in 3 days");
    expect(screen.getByTestId("renewal-notice").textContent).toContain("49.87");
    expect(screen.getByRole("button", { name: t.download })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.pay }));
    expect(onPay).toHaveBeenCalled();
  });

  it("an automatic charge only tells when it will be charged", () => {
    show(info({ method: "card", renewable: false }), "2026-12-17T15:00:00Z");
    expect(screen.getByTestId("renewal-notice").textContent).toContain("card on file");
    expect(screen.queryByRole("button", { name: t.pay })).toBeNull();
  });

  it("late: says until when the plan keeps working; no pay button without permission", () => {
    show(info(), "2026-12-22T15:00:00Z", false);
    expect(screen.getByTestId("renewal-notice").textContent).toContain("keeps working until");
    expect(screen.queryByRole("button", { name: t.pay })).toBeNull();
  });
});
