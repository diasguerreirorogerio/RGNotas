import { describe, expect, it } from "vitest";
import { closingReceiptHtml, meansOrder, todayInSaoPaulo } from "@/lib/cash-closing";
import type { NfceCashClosing } from "@/lib/nfe";

describe("cash closing helpers", () => {
  it("prints an 80 mm page with the texts escaped and no outside resource", () => {
    const html = closingReceiptHtml({ title: "FECHAMENTO", company: "Loja <A&B>", date: "10/12/2026", generatedAt: "Gerado", rows: [["Pix (2)", "R$ 20,00"], "rule"] });
    expect(html).toContain("size: 80mm");
    expect(html).toContain("Loja &lt;A&amp;B&gt;");
    expect(html).toContain("<span>Pix (2)</span><span>R$ 20,00</span>");
    expect(html).not.toMatch(/<script|<link|src=/);
  });

  it("knows the São Paulo day even when UTC is already the next one", () => {
    expect(todayInSaoPaulo(new Date("2026-12-11T02:30:00Z"))).toBe("2026-12-10");
    expect(todayInSaoPaulo(new Date("2026-12-10T12:00:00Z"))).toBe("2026-12-10");
  });

  it("lists cash first, then the others by code", () => {
    const closing = { byMeans: [{ tPag: "17", count: 1, amount: "1" }, { tPag: "04", count: 1, amount: "1" }, { tPag: "01", count: 1, amount: "1" }] } as NfceCashClosing;
    expect(meansOrder(closing).map((m) => m.tPag)).toEqual(["01", "04", "17"]);
  });
});
