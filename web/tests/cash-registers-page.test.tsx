// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CashRegistersPage from "@/app/(dashboard)/app/pos/registers/page";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ companies: vi.fn(), list: vi.fn(), detail: vi.fn() }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, collectAll: async () => mocks.companies() };
});
vi.mock("@/lib/cash-sessions", async (original) => {
  const cash = await original<typeof import("@/lib/cash-sessions")>();
  return { ...cash, cashSessions: { ...cash.cashSessions, list: mocks.list, detail: mocks.detail } };
});

const t = messages.CashRegisters;
const base = { companyId: "c1", operatorId: "u1", openingFloat: "100.00", note: null };
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><CashRegistersPage /></NextIntlClientProvider>);

beforeEach(() => {
  localStorage.clear();
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
});
afterEach(cleanup);

describe("Registers page", () => {
  it("lists registers with the difference and opens one", async () => {
    mocks.list.mockResolvedValue([
      { ...base, id: "s2", operatorName: "Bia", openedAt: "2026-12-18T13:00:00Z", closedAt: null, closedByName: null, countedCash: null, expectedCash: null },
      { ...base, id: "s1", operatorName: "Ana", openedAt: "2026-12-17T12:00:00Z", closedAt: "2026-12-17T20:00:00Z", closedByName: "Carla", countedCash: "160.00", expectedCash: "170.00" },
    ]);
    mocks.detail.mockResolvedValue({
      ...base, id: "s1", operatorName: "Ana", openedAt: "2026-12-17T12:00:00Z", closedAt: "2026-12-17T20:00:00Z", closedByName: "Carla", countedCash: "160.00", expectedCash: "170.00", difference: "-10.00",
      movements: [{ id: "m1", kind: "withdrawal", amount: "20.00", note: "Banco", userName: "Ana", createdAt: "2026-12-17T15:00:00Z" }],
      sales: { sold: { count: 3, total: "90.00" } },
      totals: { openingFloat: "100.00", supplies: "0.00", withdrawals: "20.00", salesCash: "90.00", expectedCash: "170.00" },
    });
    renderPage();
    expect((await screen.findAllByText("Ana")).length).toBeGreaterThan(0);
    expect(screen.getByText(t.stillOpen)).toBeTruthy();
    expect(screen.getByText("− R$10.00")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: t.details })[1]);
    const detail = within(await screen.findByTestId("register-detail"));
    expect(detail.getByText("R$10.00 was missing from the drawer.")).toBeTruthy();
    expect(detail.getByText(/Closed by Carla/)).toBeTruthy();
    expect(detail.getByText(/Banco/)).toBeTruthy();
  });

  it("points to the quick sale when there is no register", async () => {
    mocks.list.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(t.empty.title)).toBeTruthy();
  });
});
