// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SalespeoplePage from "@/app/(dashboard)/app/pos/salespeople/page";
import type { Salesperson } from "@/lib/api";
import { parsePercent, thisMonth } from "@/lib/salespeople";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ companies: vi.fn(), list: vi.fn(), create: vi.fn(), update: vi.fn(), commissions: vi.fn(), success: vi.fn(), error: vi.fn(), canEdit: true }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: (p: string) => p === "nfe.documents.view" || mocks.canEdit, fiscalEnvironment: "test" }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  collectAll: async () => mocks.companies(),
  salespeople: { list: mocks.list, create: mocks.create, update: mocks.update, commissions: mocks.commissions },
}));

const t = messages.Salespeople;
const person = (over: Partial<Salesperson> = {}): Salesperson => ({ id: "v1", companyId: "c1", name: "Bruno", commissionPercent: "2.50", active: true, createdAt: "", ...over });
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><SalespeoplePage /></NextIntlClientProvider>);

beforeEach(() => {
  for (const mock of [mocks.companies, mocks.list, mocks.create, mocks.update, mocks.commissions, mocks.success, mocks.error]) mock.mockReset();
  mocks.canEdit = true;
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }]);
  mocks.list.mockResolvedValue([person()]);
  mocks.commissions.mockResolvedValue({ month: thisMonth(), lines: [{ salespersonId: "v1", name: "Bruno", commissionPercent: "2.50", active: true, notes: 3, total: "400.50", commission: "10.01" }] });
});
afterEach(cleanup);

describe("salespeople helpers", () => {
  it("reads a commission rate and the month in São Paulo", () => {
    expect(parsePercent("2,5")).toBe(2.5);
    expect(parsePercent("10%")).toBe(10);
    expect(parsePercent("100")).toBe(100);
    expect(parsePercent("100.01")).toBeNull();
    expect(parsePercent("-1")).toBeNull();
    expect(parsePercent("abc")).toBeNull();
    expect(thisMonth(new Date("2027-01-01T02:00:00Z"))).toBe("2026-12");
  });
});

describe("Salespeople page", () => {
  it("shows the month commission of each salesperson", async () => {
    renderPage();
    const report = await screen.findByRole("region", { name: t.report.title });
    await waitFor(() => expect(within(report).getAllByText("R$10.01").length).toBeGreaterThan(0));
    expect(mocks.commissions).toHaveBeenCalledWith("c1", thisMonth(), expect.anything());
    expect(within(report).getByText("Total commission: R$10.01")).toBeTruthy();
  });

  it("adds a salesperson and refuses a rate above 100%", async () => {
    mocks.create.mockResolvedValue(person({ id: "v2", name: "Ana" }));
    renderPage();
    const form = within(await screen.findByRole("form", { name: t.form.title }));
    fireEvent.change(form.getByLabelText(t.form.name), { target: { value: "Ana" } });
    fireEvent.change(form.getByLabelText(t.form.rate), { target: { value: "150" } });
    fireEvent.click(form.getByRole("button", { name: t.form.save }));
    expect(await form.findByRole("alert")).toBeTruthy();
    fireEvent.change(form.getByLabelText(t.form.rate), { target: { value: "3,5" } });
    fireEvent.click(form.getByRole("button", { name: t.form.save }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith("c1", { name: "Ana", commissionPercent: 3.5 }));
  });

  it("deactivates a salesperson, keeping the name and the rate", async () => {
    mocks.update.mockResolvedValue(person({ active: false }));
    renderPage();
    const people = await screen.findByRole("region", { name: t.people.title });
    await waitFor(() => expect(within(people).getAllByRole("button", { name: "Deactivate Bruno" }).length).toBeGreaterThan(0));
    fireEvent.click(within(people).getAllByRole("button", { name: "Deactivate Bruno" })[0]);
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("c1", "v1", { name: "Bruno", commissionPercent: 2.5, active: false }));
  });

  it("shows no form to who can only look", async () => {
    mocks.canEdit = false;
    renderPage();
    await screen.findByRole("region", { name: t.report.title });
    expect(screen.queryByRole("form", { name: t.form.title })).toBeNull();
  });
});
