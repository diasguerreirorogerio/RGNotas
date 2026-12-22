// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NcmSearch } from "@/components/nfe/ncm-search";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ search: vi.fn(), check: vi.fn() }));
vi.mock("@/lib/ncm", async (original) => ({ ...(await original<typeof import("@/lib/ncm")>()), ncm: { search: mocks.search, check: mocks.check } }));

const t = messages.Nfe.form.items.ncmSearch;
const entry = { code: "61091000", description: "De algodão", heading: "Camisetas", validFrom: null, validTo: null };
const renderIt = (props: Partial<Parameters<typeof NcmSearch>[0]> = {}) => render(<NextIntlClientProvider locale="en" messages={messages}><NcmSearch code="" description="camiseta" onPick={() => undefined} {...props} /></NextIntlClientProvider>);

afterEach(() => { cleanup(); mocks.search.mockReset(); mocks.check.mockReset(); });

describe("NCM search under the item", () => {
  it("searches by the description and fills the NCM picked", async () => {
    mocks.search.mockResolvedValue({ status: "ok", source: "siscomex", updatedAt: null, items: [entry] });
    const onPick = vi.fn();
    renderIt({ onPick });
    fireEvent.click(screen.getByRole("button", { name: t.byDescription }));
    fireEvent.click(await screen.findByRole("button", { name: /6109\.10\.00/ }));
    expect(mocks.search).toHaveBeenCalledWith("camiseta");
    expect(onPick).toHaveBeenCalledWith("61091000");
  });

  it("hides the search when the table is not installed and keeps the link to the portal", async () => {
    mocks.search.mockResolvedValue({ status: "unavailable", items: [] });
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: t.byDescription }));
    await waitFor(() => expect(screen.queryByRole("button", { name: t.byDescription })).toBeNull());
    expect(screen.getByRole("link", { name: messages.Nfe.form.items.ncmLookup })).toBeTruthy();
  });

  it("warns about an expired NCM", async () => {
    mocks.check.mockResolvedValue({ status: "expired", entry: { ...entry, validTo: "2026-03-31" } });
    renderIt({ code: "61091000" });
    expect((await screen.findByRole("alert")).textContent).toContain("31/03/2026");
  });
});
