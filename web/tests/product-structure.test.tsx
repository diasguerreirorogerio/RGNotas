// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KitModal } from "@/components/products/kit-modal";
import { VariantsModal } from "@/components/products/variants-modal";
import { isKit, isKitPart, parseOptions, previewLabels, variantOf } from "@/lib/product-structure";
import type { ProductStructure } from "@/lib/product-structure";
import type { ProductFavorite } from "@/lib/types";
import messages from "@/messages/en.json";

const mocks = vi.hoisted(() => ({ createVariants: vi.fn(), setKit: vi.fn() }));
vi.mock("@/lib/api", async (original) => {
  const api = await original<typeof import("@/lib/api")>();
  return { ...api, productStructure: { get: vi.fn(), createVariants: mocks.createVariants, setKit: mocks.setKit } };
});

const product = (id: string, description: string): ProductFavorite => ({ id, companyId: "c1", description, code: "", gtin: null, ncm: "61091000", cest: null, cfop: "5102", unit: "UN", unitPrice: 49.9, csosn: null, origin: null, createdAt: "2026-11-01T00:00:00Z" });
const t = messages.Products;
const wrap = (node: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>);

beforeEach(() => { mocks.createVariants.mockReset(); mocks.setKit.mockReset(); });
afterEach(cleanup);

describe("product structure helpers", () => {
  it("reads the options typed and combines them in order", () => {
    expect(parseOptions("P, m; G\nP\n ,M")).toEqual(["P", "m", "G"]);
    expect(previewLabels(["P", "M"], ["Azul", "Preto"])).toEqual(["P Azul", "P Preto", "M Azul", "M Preto"]);
    expect(previewLabels([], ["Azul"])).toEqual(["Azul"]);
    expect(previewLabels(["38"], [])).toEqual(["38"]);
  });

  it("tells variations, kits and kit parts apart", () => {
    const structure: ProductStructure = {
      variants: [{ id: "v1", variantOf: "p1", variant: "P" }],
      kits: [{ kitId: "k1", componentId: "p2", quantity: 2 }],
    };
    expect(variantOf(structure, "v1")?.variant).toBe("P");
    expect(variantOf(structure, "p1")).toBeUndefined();
    expect(isKit(structure, "k1")).toBe(true);
    expect(isKitPart(structure, "p2")).toBe(true);
    expect(isKitPart(structure, "k1")).toBe(false);
  });
});

describe("VariantsModal", () => {
  it("previews the combinations and creates them", async () => {
    mocks.createVariants.mockResolvedValue([{ id: "v1", variantOf: "p1", variant: "P Azul" }, { id: "v2", variantOf: "p1", variant: "M Azul" }]);
    const onSaved = vi.fn();
    wrap(<VariantsModal companyId="c1" product={product("p1", "Camiseta")} onClose={() => {}} onSaved={onSaved} />);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(t.variants.sizes), { target: { value: "P, M" } });
    fireEvent.change(dialog.getByLabelText(t.variants.colors), { target: { value: "Azul" } });
    expect(dialog.getByTestId("variants-preview").textContent).toContain("Camiseta P Azul · Camiseta M Azul");
    fireEvent.click(dialog.getByRole("button", { name: "Create 2 products" }));
    await waitFor(() => expect(mocks.createVariants).toHaveBeenCalledWith("c1", "p1", { sizes: ["P", "M"], colors: ["Azul"] }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(2));
  });

  it("does not create an empty grid", () => {
    wrap(<VariantsModal companyId="c1" product={product("p1", "Camiseta")} onClose={() => {}} onSaved={() => {}} />);
    const button = within(screen.getByRole("dialog")).getByRole("button", { name: "Create" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

describe("KitModal", () => {
  const structure: ProductStructure = { variants: [], kits: [{ kitId: "other-kit", componentId: "p2", quantity: 1 }] };
  const products = [product("kit", "Kit presente"), product("p2", "Caneca"), product("p3", "Camiseta"), product("other-kit", "Outro kit")];

  it("offers only plain products and saves what goes in the kit", async () => {
    mocks.setKit.mockResolvedValue([{ kitId: "kit", componentId: "p2", quantity: 2 }]);
    const onSaved = vi.fn();
    wrap(<KitModal companyId="c1" product={products[0]} products={products} structure={structure} onClose={() => {}} onSaved={onSaved} />);
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(t.kit.none)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: t.kit.add }));
    const select = dialog.getByLabelText(t.kit.product) as HTMLSelectElement;
    const options = [...select.options].map((option) => option.textContent);
    expect(options).toEqual([t.kit.choose, "Caneca", "Camiseta"]);
    fireEvent.change(select, { target: { value: "p2" } });
    fireEvent.change(dialog.getByLabelText(t.kit.quantity), { target: { value: "2" } });
    fireEvent.click(dialog.getByRole("button", { name: t.kit.save }));
    await waitFor(() => expect(mocks.setKit).toHaveBeenCalledWith("c1", "kit", [{ productId: "p2", quantity: 2 }]));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith([{ kitId: "kit", componentId: "p2", quantity: 2 }]));
  });

  it("keeps save off while a line has no product", () => {
    wrap(<KitModal companyId="c1" product={products[0]} products={products} structure={structure} onClose={() => {}} onSaved={() => {}} />);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: t.kit.add }));
    expect((dialog.getByRole("button", { name: t.kit.save }) as HTMLButtonElement).disabled).toBe(true);
  });
});
