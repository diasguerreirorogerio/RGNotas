// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SalesTeamPage from "@/app/(dashboard)/app/sales-team/page";
import type { SalesCustomer, SalesTeamLine } from "@/lib/api";
import { filterCustomers, parseGoal } from "@/lib/sales-team";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ results: vi.fn(), customers: vi.fn(), assign: vi.fn(), products: vi.fn(), people: vi.fn(), update: vi.fn(), success: vi.fn(), error: vi.fn(), allowed: true }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => mocks.allowed, fiscalEnvironment: "test" }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  collectAll: async () => [{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }],
  salespeople: { list: mocks.people, update: mocks.update },
  salesTeam: { results: mocks.results, customers: mocks.customers, assign: mocks.assign, products: mocks.products },
}));

const t = messages.SalesTeam;
const line: SalesTeamLine = { salespersonId: "v1", name: "Ana", commissionPercent: "3.00", active: true, notes: 1, total: "100.00", commission: "3.00", orders: 2, soldCents: 50000, visits: 1, customers: 4, memberEmail: null, maxDiscountPercent: "5.00", monthlyGoalCents: 100000 };
const customer = (over: Partial<SalesCustomer> = {}): SalesCustomer => ({ taxId: "11222333000181", name: "Mercearia São João", phone: null, address: { city: "Anápolis", state: "GO" }, salespersonId: "v1", weekdays: 2, position: 1, lastPurchaseAt: null, overdueCents: 1500, overdueSince: "2026-12-01", ...over });
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><SalesTeamPage /></NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of [mocks.results, mocks.customers, mocks.assign, mocks.products, mocks.people, mocks.update, mocks.success, mocks.error]) mock.mockReset();
  mocks.allowed = true;
  mocks.results.mockResolvedValue({ month: "2026-12", lines: [line], visits: [{ id: "x", salespersonId: "v1", customerTaxId: null, customerName: "Bar do Zé", outcome: "price", note: "10% more", visitedAt: "2026-12-10T12:00:00Z" }] });
  mocks.people.mockResolvedValue([{ id: "v1", companyId: "c1", name: "Ana", commissionPercent: "3.00", active: true, createdAt: "" }]);
  mocks.customers.mockResolvedValue([customer(), customer({ taxId: "52998224725", name: "Helena", salespersonId: null, weekdays: 0 })]);
});
afterEach(cleanup);

describe("sales team helpers", () => {
  it("reads a goal typed in Brazilian", () => {
    expect(parseGoal("1.500")).toBe(150000);
    expect(parseGoal("R$ 1.500,50")).toBe(150050);
    expect(parseGoal("1500.5")).toBe(150050);
    expect(parseGoal("")).toBeUndefined();
    expect(parseGoal("abc")).toBeNull();
  });
  it("finds customers by name, city, document and salesperson", () => {
    const all = [customer(), customer({ taxId: "52998224725", name: "Helena", address: null, salespersonId: null })];
    expect(filterCustomers(all, "sao joao", "").map((c) => c.name)).toEqual(["Mercearia São João"]);
    expect(filterCustomers(all, "11.222.333/0001-81", "")).toHaveLength(1);
    expect(filterCustomers(all, "", "none").map((c) => c.name)).toEqual(["Helena"]);
    expect(filterCustomers(all, "helena", "v1")).toEqual([]);
  });
});

describe("Sales team page", () => {
  it("shows the goal and saves the access, the discount limit and the goal of a salesperson", async () => {
    mocks.update.mockResolvedValue({});
    renderPage();
    expect((await screen.findAllByText("50%")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Price: 10% more").length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Set up Ana" })[0]);
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(t.settings.email), { target: { value: "ana@loja.com" } });
    fireEvent.change(dialog.getByLabelText(t.settings.discount), { target: { value: "150" } });
    fireEvent.click(dialog.getByRole("button", { name: t.settings.save }));
    expect(await dialog.findByRole("alert")).toBeTruthy();
    fireEvent.change(dialog.getByLabelText(t.settings.discount), { target: { value: "0" } });
    fireEvent.change(dialog.getByLabelText(t.settings.goal), { target: { value: "" } });
    fireEvent.click(dialog.getByRole("button", { name: t.settings.save }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("c1", "v1", { name: "Ana", commissionPercent: 3, memberEmail: "ana@loja.com", maxDiscountPercent: 0, monthlyGoalCents: null }));
  });

  it("gives a customer to a salesperson and marks a visit day", async () => {
    mocks.assign.mockResolvedValue(null);
    renderPage();
    fireEvent.click(await screen.findByRole("tab", { name: t.tab.customers }));
    fireEvent.change((await screen.findAllByLabelText("Salesperson of Helena"))[0], { target: { value: "v1" } });
    await waitFor(() => expect(mocks.assign).toHaveBeenCalledWith("c1", "52998224725", { salespersonId: "v1", weekdays: 0, position: 1 }));
    fireEvent.click(screen.getAllByRole("button", { name: "Tue, visit to Mercearia São João" })[0]);
    await waitFor(() => expect(mocks.assign).toHaveBeenCalledWith("c1", "11222333000181", { salespersonId: "v1", weekdays: 6, position: 1 }));
  });

  it("is closed to who does not manage the team", () => {
    mocks.allowed = false;
    renderPage();
    expect(screen.getByText(t.noPermission)).toBeTruthy();
    expect(mocks.results).not.toHaveBeenCalled();
  });
});
