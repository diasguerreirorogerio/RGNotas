// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { clearPosCache, isConnectionError, posCacheKey, readCart, readPendingKey, readSnapshot, saveCart, savePendingKey, saveSnapshot } from "@/lib/pos-offline";
import { ApiError } from "@/lib/api";
import type { CartLine } from "@/lib/pos";

afterEach(() => { localStorage.clear(); });

const line = (productId: string, quantity = 1): CartLine => ({ productId, code: productId, gtin: null, description: `Produto ${productId}`, ncm: "61091000", cest: null, cfop: "5102", unit: "UN", unitPrice: 10, quantity, csosn: null });

describe("caixa resiliente", () => {
  it("keeps and reads back a snapshot with when it was saved", () => {
    saveSnapshot(posCacheKey.products("c1"), [{ id: "p1" }], new Date("2026-12-27T15:00:00Z"));
    expect(readSnapshot(posCacheKey.products("c1"))).toEqual({ data: [{ id: "p1" }], savedAt: "2026-12-27T15:00:00.000Z" });
    localStorage.setItem(posCacheKey.products("c2"), "{broken");
    expect(readSnapshot(posCacheKey.products("c2"))).toBeNull();
    localStorage.setItem(posCacheKey.products("c3"), JSON.stringify({ v: 99, savedAt: "x", data: [] }));
    expect(readSnapshot(posCacheKey.products("c3"))).toBeNull();
  });

  it("keeps the cart per company, drops bad lines and forgets an empty cart", () => {
    saveCart("c1", [line("a", 2), line("b")]);
    expect(readCart("c1").map((l) => l.productId)).toEqual(["a", "b"]);
    expect(readCart("c2")).toEqual([]);
    saveSnapshot(posCacheKey.cart("c3"), [line("ok"), { ...line("neg"), quantity: -1 }, { ...line("nan"), unitPrice: Number.NaN }, null]);
    expect(readCart("c3").map((l) => l.productId)).toEqual(["ok"]);
    saveCart("c1", []);
    expect(localStorage.getItem(posCacheKey.cart("c1"))).toBeNull();
  });

  it("keeps the key of a sale that failed for lack of connection", () => {
    savePendingKey("c1", { body: "{}", value: "k-1" });
    expect(readPendingKey("c1")).toEqual({ body: "{}", value: "k-1" });
    savePendingKey("c1", null);
    expect(readPendingKey("c1")).toBeNull();
  });

  it("clears only what the quick sale kept, on sign-out", () => {
    saveCart("c1", [line("a")]);
    saveSnapshot(posCacheKey.companies("test"), []);
    localStorage.setItem("rgnotas_fiscal_environment", "live");
    clearPosCache();
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem("rgnotas_fiscal_environment")).toBe("live");
  });

  it("tells a connection failure from a refusal", () => {
    expect(isConnectionError(new ApiError(0, "Could not connect"))).toBe(true);
    expect(isConnectionError(new ApiError(422, "invalid"))).toBe(false);
    expect(isConnectionError(new Error("x"))).toBe(false);
  });
});
