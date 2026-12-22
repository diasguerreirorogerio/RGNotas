// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerPortalModal } from "@/components/customers/customer-portal-modal";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ link: vi.fn(), companies: vi.fn() }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, collectAll: async () => mocks.companies(), companies: { ...api.companies, customerPortalLink: mocks.link } };
});

const t = messages.Customers.portal;
const customer = { taxId: "52998224725", name: "Maria", email: null, lastUsedAt: "", createdAt: "", updatedAt: "" };

beforeEach(() => {
  mocks.companies.mockResolvedValue([{ id: "c1", legalName: "Loja", tradeName: null }]);
  mocks.link.mockReset();
});
afterEach(cleanup);

describe("customer notes page link", () => {
  it("makes the link of the company and replaces it on request", async () => {
    mocks.link.mockResolvedValueOnce({ url: "https://api.rgnotas.test/c/aaa" }).mockResolvedValueOnce({ url: "https://api.rgnotas.test/c/bbb" });
    render(<NextIntlClientProvider locale="en" messages={messages}><CustomerPortalModal customer={customer} onClose={() => undefined} /></NextIntlClientProvider>);
    await waitFor(() => expect(mocks.companies).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole("button", { name: t.make }));
    expect(await screen.findByDisplayValue("https://api.rgnotas.test/c/aaa")).toBeTruthy();
    expect(mocks.link).toHaveBeenCalledWith("c1", "52998224725", false);
    expect(screen.getByRole("link", { name: t.whatsapp }).getAttribute("href")).toContain(encodeURIComponent("https://api.rgnotas.test/c/aaa"));
    fireEvent.click(screen.getByRole("button", { name: t.renew }));
    expect(await screen.findByDisplayValue("https://api.rgnotas.test/c/bbb")).toBeTruthy();
    expect(mocks.link).toHaveBeenLastCalledWith("c1", "52998224725", true);
  });
});
