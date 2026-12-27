import { describe, expect, it } from "vitest";
import { addToCart, cartTotal, changeFor, exactProduct, parseEntry, searchProducts, setQuantity, toSaleInput } from "@/lib/pos";
import type { ProductFavorite } from "@/lib/types";

const product = (id: string, description: string, code: string, gtin: string | null, unitPrice: number, extra: Partial<ProductFavorite> = {}): ProductFavorite => ({ id, companyId: "c1", description, code, gtin, ncm: "61091000", cest: null, cfop: null, unit: "UN", unitPrice, csosn: null, origin: null, createdAt: "2026-11-01T00:00:00Z", ...extra });
const shirt = product("p1", "Camiseta algodão", "CAM-1", "7891234567895", 49.9, { csosn: "102", cest: "2801000" });
const cap = product("p2", "Boné", "BON-1", null, 29.9, { cfop: "5405", unit: "PC" });
const rice = product("p3", "Arroz 5kg", "ARZ", "7890000000017", 25.33);

describe("quick sale", () => {
  it("reads a quantity before * or x", () => {
    expect(parseEntry("3*7891234567895")).toEqual({ quantity: 3, term: "7891234567895" });
    expect(parseEntry("2x boné")).toEqual({ quantity: 2, term: "boné" });
    expect(parseEntry("0,5 * arroz")).toEqual({ quantity: 0.5, term: "arroz" });
    expect(parseEntry("camiseta")).toEqual({ quantity: 1, term: "camiseta" });
    expect(parseEntry("0*arroz")).toEqual({ quantity: 1, term: "0*arroz" });
  });

  it("finds the product of a barcode or a code, and searches by name ignoring accents", () => {
    const all = [shirt, cap, rice];
    expect(exactProduct(all, "7891234567895")).toBe(shirt);
    expect(exactProduct(all, "bon-1")).toBe(cap);
    expect(exactProduct(all, "camiseta")).toBeUndefined();
    expect(searchProducts(all, "bone")).toEqual([cap]);
    expect(searchProducts(all, "7890000")).toEqual([rice]);
    expect(searchProducts(all, "")).toEqual([]);
  });

  it("adds to the same line, changes and removes quantities", () => {
    let cart = addToCart([], shirt);
    cart = addToCart(cart, cap, 2);
    cart = addToCart(cart, shirt, 2);
    expect(cart.map((l) => [l.description, l.quantity])).toEqual([["Camiseta algodão", 3], ["Boné", 2]]);
    expect(cart[1]).toMatchObject({ cfop: "5405", unit: "PC" });
    expect(cart[0].cfop).toBe("5102");
    cart = setQuantity(cart, "p2", 0);
    expect(cart).toHaveLength(1);
    expect(cartTotal(addToCart(cart, rice, 3))).toBe(225.69);
  });

  it("works out the change in cents", () => {
    expect(changeFor(225.69, 250)).toBe(24.31);
    expect(changeFor(50, 20)).toBe(0);
  });

  it("turns a cash sale into an NFC-e with what was received and the change", () => {
    const cart = addToCart(addToCart([], shirt, 2), cap);
    expect(toSaleInput({ companyId: "c1", cart, means: "01", received: 150, taxId: "123.456.789-09", email: "" })).toEqual({
      companyId: "c1",
      recipient: { taxId: "12345678909" },
      items: [
        { code: "CAM-1", gtin: "7891234567895", description: "Camiseta algodão", ncm: "61091000", cest: "2801000", cfop: "5102", unit: "UN", quantity: 2, unitPrice: 49.9, tax: { csosn: "102" } },
        { code: "BON-1", description: "Boné", ncm: "61091000", cfop: "5405", unit: "PC", quantity: 1, unitPrice: 29.9 },
      ],
      payments: [{ tPag: "01", amount: 150 }],
      change: 20.3,
      sendEmail: false,
    });
  });

  it("takes the cashback used off the items and the payment", () => {
    const cart = addToCart(addToCart([], shirt, 2), cap); // 99,80 + 29,90 = 129,70
    const input = toSaleInput({ companyId: "c1", cart, means: "01", received: 130, taxId: "123.456.789-09", email: "", discountCents: 1000 });
    const discount = input.items.reduce((sum, item) => sum + Math.round((item.discount ?? 0) * 100), 0);
    expect(discount).toBe(1000);
    expect(input.payments).toEqual([{ tPag: "01", amount: 130 }]);
    expect(input.change).toBe(10.3);
    expect(toSaleInput({ companyId: "c1", cart, means: "17", received: 0, taxId: "", email: "", discountCents: 1000 }).payments).toEqual([{ tPag: "17", amount: 119.7 }]);
  });

  it("puts the name of a picked customer on the note only with the document", () => {
    const cart = addToCart([], rice);
    expect(toSaleInput({ companyId: "c1", cart, means: "17", received: 0, taxId: "529.982.247-25", email: "", name: " Maria da Silva " }).recipient).toEqual({ taxId: "52998224725", name: "Maria da Silva" });
    expect(toSaleInput({ companyId: "c1", cart, means: "17", received: 0, taxId: "", email: "", name: "Maria" })).not.toHaveProperty("recipient");
  });

  it("pays the total exactly with Pix or card, and sends the e-mail when there is one", () => {
    const input = toSaleInput({ companyId: "c1", cart: addToCart([], rice), means: "17", received: 100, taxId: "", email: " cliente@exemplo.com " });
    expect(input.payments).toEqual([{ tPag: "17", amount: 25.33 }]);
    expect(input).not.toHaveProperty("change");
    expect(input.recipient).toEqual({ email: "cliente@exemplo.com" });
    expect(input.sendEmail).toBe(true);
  });
});
