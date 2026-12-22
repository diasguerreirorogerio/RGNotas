// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MeiReportPage from "@/app/(dashboard)/app/reports/mei/page";
import { centsToField, reaisOf, type MeiReport } from "@/lib/mei-report";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ report: vi.fn(), save: vi.fn(), companies: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true, fiscalEnvironment: "live" }) }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, collectAll: async () => mocks.companies(), companies: { ...api.companies, meiReport: mocks.report, setMeiWithoutNote: mocks.save } };
});

const zero = { commerce: 0, industry: 0, services: 0 };
const report = (march = { commerce: 0, industry: 0, services: 0 }): MeiReport => {
  const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, withNote: zero, withoutNote: zero, total: 0 }));
  months[2] = { month: 3, withNote: { commerce: 10000, industry: 2000, services: 5000 }, withoutNote: march, total: 17000 + march.commerce + march.industry + march.services };
  const total = months.reduce((sum, m) => sum + m.total, 0);
  return { year: 2026, months, totals: { withNote: { commerce: 10000, industry: 2000, services: 5000 }, withoutNote: march, total }, company: { id: "c1", legalName: "Loja da Ana MEI", taxId: "11222333000181" }, isMei: true, live: true };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-15T12:00:00Z"));
  mocks.report.mockReset(); mocks.save.mockReset();
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Loja da Ana MEI", tradeName: null }]);
  mocks.report.mockResolvedValue(report());
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("money fields of the MEI report", () => {
  it("reads reais as typed and shows cents back", () => {
    expect(reaisOf("1.234,56")).toBe(1234.56);
    expect(reaisOf("10.5")).toBe(10.5);
    expect(reaisOf("")).toBe(0);
    expect(reaisOf("abc")).toBeNaN();
    expect(centsToField(0)).toBe("");
    expect(centsToField(123456)).toBe("1.234,56");
  });
});

describe("MEI monthly report page", () => {
  it("shows the current month by activity and saves what was sold without a note", async () => {
    render(<NextIntlClientProvider locale="en" messages={messages}><MeiReportPage /></NextIntlClientProvider>);
    expect((await screen.findByTestId("mei-month-total")).textContent).toContain("170.00");
    expect(mocks.report).toHaveBeenCalledWith("c1", 2026, expect.anything());
    mocks.save.mockResolvedValue(report({ commerce: 5000, industry: 0, services: 0 }));
    fireEvent.change(screen.getByLabelText(messages.Reports.mei.activity.commerce), { target: { value: "50,00" } });
    fireEvent.click(screen.getByRole("button", { name: messages.Reports.mei.save }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith("c1", 2026, 3, { commerce: 50, industry: 0, services: 0 }));
    expect((await screen.findByTestId("mei-month-total")).textContent).toContain("220.00");
    expect(screen.getByTestId("mei-year-total").textContent).toContain("220.00");
  });
});
