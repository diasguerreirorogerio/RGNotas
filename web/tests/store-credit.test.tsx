// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreCreditModal } from "@/components/customers/store-credit-modal";
import { creditState, parseReaisToCents, type StoreCreditAccount } from "@/lib/store-credit";
import type { SavedCustomer } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ account: vi.fn(), setTerms: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), storeCredit: { accounts: vi.fn(), account: mocks.account, setTerms: mocks.setTerms } }));

const t = messages.Customers.credit;
const maria: SavedCustomer = { taxId: "52998224725", name: "Maria da Silva", email: null, lastUsedAt: "2026-11-09T12:00:00Z", createdAt: "2026-11-01T12:00:00Z", updatedAt: "2026-11-09T12:00:00Z" };
const account = (over: Partial<StoreCreditAccount> = {}): StoreCreditAccount => ({ taxId: maria.taxId, name: maria.name, limitCents: 50000, days: 15, openCents: 12000, overdueCents: 3000, availableCents: 38000, ...over });
const renderUI = (node: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>);

beforeEach(() => { mocks.account.mockReset(); mocks.setTerms.mockReset(); });
afterEach(cleanup);

describe("creditState", () => {
  it("tells what stops a sale on credit", () => {
    expect(creditState("", account(), 100).kind).toBe("pick");
    expect(creditState("52998224725", undefined, 100).kind).toBe("loading");
    expect(creditState("52998224725", null, 100).kind).toBe("unknown");
    expect(creditState("52998224725", account({ limitCents: null, availableCents: null }), 100).kind).toBe("off");
    expect(creditState("52998224725", account(), 38000).kind).toBe("ok");
    expect(creditState("52998224725", account(), 38001)).toMatchObject({ kind: "over", excessCents: 1 });
  });

  it("reads reais as cents", () => {
    expect(parseReaisToCents("1.234,56")).toBe(123456);
    expect(parseReaisToCents("500")).toBe(50000);
    expect(parseReaisToCents("")).toBeNull();
    expect(parseReaisToCents("12,345")).toBeNaN();
  });
});

describe("StoreCreditModal", () => {
  it("shows what is open and saves a new limit", async () => {
    mocks.account.mockResolvedValue({ ...account(), debts: [{ receivableId: "r1", documentType: "nfce", documentId: "n1", documentNumber: "31", amountCents: 12000, dueDate: "2027-01-04", createdAt: "2026-12-20T15:00:00Z" }] });
    mocks.setTerms.mockResolvedValue(account({ limitCents: 80000 }));
    const onSaved = vi.fn();
    renderUI(<StoreCreditModal customer={maria} canEdit onClose={() => {}} onSaved={onSaved} />);
    const dialog = within(screen.getByRole("dialog"));
    expect((await dialog.findByTestId("credit-summary")).textContent).toContain("R$380.00");
    expect(dialog.getByRole("link", { name: "NFC-e 31" }).getAttribute("href")).toBe("/app/nfe/n1");
    const limit = dialog.getByLabelText(t.limit) as HTMLInputElement;
    expect(limit.value).toBe("500.00");
    fireEvent.change(limit, { target: { value: "800" } });
    fireEvent.change(dialog.getByLabelText(t.days), { target: { value: "" } });
    fireEvent.click(dialog.getByRole("button", { name: t.save }));
    await waitFor(() => expect(mocks.setTerms).toHaveBeenCalledWith("52998224725", { limitCents: 80000, days: null }));
    expect(onSaved).toHaveBeenCalledWith("Maria da Silva can buy on credit up to R$800.00.");
  });

  it("turns store credit off with a blank limit", async () => {
    mocks.account.mockResolvedValue({ ...account(), debts: [] });
    mocks.setTerms.mockResolvedValue(account({ limitCents: null, availableCents: null }));
    const onSaved = vi.fn();
    renderUI(<StoreCreditModal customer={maria} canEdit onClose={() => {}} onSaved={onSaved} />);
    const dialog = within(screen.getByRole("dialog"));
    await dialog.findByTestId("credit-summary");
    fireEvent.change(dialog.getByLabelText(t.limit), { target: { value: "" } });
    fireEvent.click(dialog.getByRole("button", { name: t.save }));
    await waitFor(() => expect(mocks.setTerms).toHaveBeenCalledWith("52998224725", { limitCents: null, days: 15 }));
    expect(onSaved).toHaveBeenCalledWith(t.turnedOff.replace("{name}", "Maria da Silva"));
  });
});
