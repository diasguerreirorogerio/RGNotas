// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CashClosingPage from "@/app/(dashboard)/app/pos/closing/page";
import { ApiError } from "@/lib/api";
import type { NfceCashClosing } from "@/lib/nfe";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ companies: vi.fn(), closing: vi.fn(), print: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), collectAll: async () => mocks.companies() }));
vi.mock("@/lib/nfe", async (original) => ({ ...(await original<typeof import("@/lib/nfe")>()), getNfceCashClosing: mocks.closing }));
vi.mock("@/lib/cash-closing", async (original) => ({ ...(await original<typeof import("@/lib/cash-closing")>()), printHtml: mocks.print }));

const t = messages.CashClosing;
const day = (over: Partial<NfceCashClosing> = {}): NfceCashClosing => ({
  companyId: "c1", date: "2026-11-09", generatedAt: "2026-11-09T22:00:00Z",
  sold: { count: 3, total: "85.10" }, offline: { count: 1, total: "0.10" },
  byMeans: [{ tPag: "17", count: 2, amount: "20.00" }, { tPag: "01", count: 2, amount: "60.00" }],
  change: "5.00", cashInDrawer: "55.00", cancelled: { count: 1, total: "20.00" }, pending: { count: 0, total: "0.00" }, notIssued: 1,
  firstNumber: 10, lastNumber: 13, ...over,
});
const renderPage = () => render(<NextIntlClientProvider locale="en" messages={messages}><CashClosingPage /></NextIntlClientProvider>);

beforeEach(() => {
  localStorage.clear();
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Acme Ltda", tradeName: "Acme" }, { id: "c2", legalName: "Beta Ltda", tradeName: "" }]);
  mocks.closing.mockImplementation(async (companyId: string, date: string) => day({ companyId, date }));
});
afterEach(cleanup);

describe("Cash closing page", () => {
  it("shows today's totals of the company the quick sale remembers", async () => {
    localStorage.setItem("rgnotas.pos.company", "c2");
    renderPage();
    expect(await screen.findByTestId("cash-closing")).toBeTruthy();
    expect(mocks.closing).toHaveBeenCalledWith("c2", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), expect.anything());
    expect(screen.getByTestId("cash-sold").textContent).toContain("85.10");
    expect(screen.getByTestId("cash-drawer").textContent).toContain("55.00");
    expect(screen.getByText(t.dayOpen)).toBeTruthy();
    const rows = screen.getAllByRole("row").map((row) => row.textContent);
    expect(rows[1]).toContain("Cash");
    expect(rows.some((row) => row?.includes(t.change))).toBe(true);
    expect(screen.getByText(/1 note issued off-line/)).toBeTruthy();
    expect(screen.getByText(/1 note was refused or discarded/)).toBeTruthy();
  });

  it("reads another day and prints the receipt of it", async () => {
    renderPage();
    await screen.findByTestId("cash-closing");
    fireEvent.change(screen.getByLabelText(t.date), { target: { value: "2026-11-09" } });
    await waitFor(() => expect(mocks.closing).toHaveBeenLastCalledWith("c1", "2026-11-09", expect.anything()));
    await waitFor(() => expect(screen.queryByText(t.dayOpen)).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: t.print }));
    expect(mocks.print).toHaveBeenCalledTimes(1);
    const html = mocks.print.mock.calls[0][0] as string;
    expect(html).toContain("CASH CLOSING");
    expect(html).toContain("Acme");
    expect(html).toContain("Cash (2)");
    expect(html).toContain("Cash in the drawer");
  });

  it("explains an error and keeps print off", async () => {
    mocks.closing.mockRejectedValue(new ApiError(422, "x", "NFCE_CASH_DATE_INVALID"));
    renderPage();
    expect(await screen.findByText(messages.ApiErrors.nfce_cash_date_invalid)).toBeTruthy();
    expect((screen.getByRole("button", { name: t.print }) as HTMLButtonElement).disabled).toBe(true);
  });
});
