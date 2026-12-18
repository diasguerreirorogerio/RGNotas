// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CashSessionPanel } from "@/components/pos/cash-session-panel";
import type { CashSessionDetail } from "@/lib/cash-sessions";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ current: vi.fn(), open: vi.fn(), move: vi.fn(), detail: vi.fn(), close: vi.fn() }));
vi.mock("@/lib/cash-sessions", async (original) => {
  const cash = await original<typeof import("@/lib/cash-sessions")>();
  return { ...cash, cashSessions: { ...cash.cashSessions, current: mocks.current, open: mocks.open, move: mocks.move, detail: mocks.detail, close: mocks.close } };
});

const t = messages.Pos.cash;
const session = (over: Partial<CashSessionDetail> = {}): CashSessionDetail => ({
  id: "s1", companyId: "c1", operatorId: "u1", operatorName: "Ana", openedAt: "2026-12-18T12:00:00Z", openingFloat: "100.00",
  closedAt: null, closedByName: null, countedCash: null, expectedCash: null, note: null, movements: [],
  sales: { sold: { count: 2, total: "70.00" }, offline: { count: 0, total: "0.00" }, byMeans: [], change: "0.00", cashInDrawer: "70.00", cancelled: { count: 0, total: "0.00" }, pending: { count: 0, total: "0.00" }, notIssued: 0, firstNumber: 1, lastNumber: 2 },
  totals: { openingFloat: "100.00", supplies: "0.00", withdrawals: "0.00", salesCash: "70.00", expectedCash: "170.00" },
  difference: null,
  ...over,
});
const onChange = vi.fn();
const renderPanel = () => render(<NextIntlClientProvider locale="en" messages={messages}><CashSessionPanel companyId="c1" refreshKey={0} onChange={onChange} /></NextIntlClientProvider>);

beforeEach(() => { Object.values(mocks).forEach((m) => m.mockReset()); onChange.mockReset(); });
afterEach(cleanup);

describe("Cash register panel", () => {
  it("opens the register with the float typed", async () => {
    mocks.current.mockResolvedValue(null);
    mocks.open.mockResolvedValue(session({ totals: { ...session().totals, expectedCash: "50.00" } }));
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: t.open }));
    fireEvent.change(screen.getByLabelText(t.floatLabel), { target: { value: "5000" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: t.openConfirm }));
    await waitFor(() => expect(mocks.open).toHaveBeenCalledWith("c1", 50));
    expect(await screen.findByText("Cash expected in the drawer: R$50.00")).toBeTruthy();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ id: "s1" }));
  });

  it("records a withdrawal and shows the new expected cash", async () => {
    mocks.current.mockResolvedValue(session());
    mocks.move.mockResolvedValue({});
    mocks.detail.mockResolvedValue(session({ totals: { ...session().totals, withdrawals: "70.00", expectedCash: "100.00" } }));
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: t.withdrawal }));
    const confirm = screen.getByRole("button", { name: t.withdrawalConfirm }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(t.amountLabel), { target: { value: "7000" } });
    fireEvent.change(screen.getByLabelText(new RegExp(t.note)), { target: { value: "Banco" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.move).toHaveBeenCalledWith("c1", "s1", "withdrawal", 70, "Banco"));
    expect(await screen.findByText("Cash expected in the drawer: R$100.00")).toBeTruthy();
  });

  it("closes showing what is missing", async () => {
    mocks.current.mockResolvedValue(session());
    mocks.close.mockResolvedValue(session({ closedAt: "2026-12-18T20:00:00Z", countedCash: "160.00", expectedCash: "170.00", difference: "-10.00" }));
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: t.close }));
    fireEvent.change(screen.getByLabelText(t.countedLabel), { target: { value: "16000" } });
    expect(screen.getByText("R$10.00 missing from the drawer.")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: t.closeConfirm }));
    await waitFor(() => expect(mocks.close).toHaveBeenCalledWith("c1", "s1", 160, ""));
    expect(await screen.findByText("Register closed with R$10.00 missing.")).toBeTruthy();
    expect(screen.getByText(t.closed)).toBeTruthy();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("warns without blocking the sale when the register cannot be read", async () => {
    mocks.current.mockRejectedValue(new Error("down"));
    renderPanel();
    expect(await screen.findByText(t.loadFailed)).toBeTruthy();
  });
});
