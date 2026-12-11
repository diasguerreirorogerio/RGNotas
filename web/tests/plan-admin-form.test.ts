import { describe, expect, it } from "vitest";
import { bodyFromForm, changesOf, discountPercent, formFromPlan, parseBrlCents } from "@/lib/plan-admin-form";
import { tiersFromQuotes } from "@/lib/plans-catalog";
import type { PlatformPlan } from "@/lib/platform-admin";

const solo: PlatformPlan = {
  slug: "solo", name: "Solo", description: "", monthlyPriceCents: 5990, annualMonthlyCents: 4190, annualDiscountPercent: 30,
  allowance: 100, maxActiveCompanies: 999999, dailyLimit: null, supportTier: "email", sellable: true, visibility: "public",
  featured: false, sortOrder: 10, priceVersion: 1, subscribers: { total: 3, paying: 2, complimentary: 1 },
};

describe("Admin → Planos form", () => {
  it.each([
    ["59,90", 5990], ["59.90", 5990], ["R$ 1.234,56", 123456], ["60", 6000], ["1,5", 150], ["abc", null], ["", null], ["1.2.3", null],
  ])("parses %s", (text, cents) => {
    expect(parseBrlCents(text)).toBe(cents);
  });

  it("shows the annual discount", () => {
    expect(discountPercent(5990, 4190)).toBe(30);
    expect(discountPercent(5990, 5990)).toBe(0);
    expect(discountPercent(null, 100)).toBe(0);
  });

  it("an untouched edit sends nothing; a new price sends only the prices", () => {
    const form = formFromPlan(solo);
    expect(form.companies).toBe("");
    const same = bodyFromForm(form, solo);
    expect("body" in same && changesOf(same.body, solo)).toEqual({});
    const priced = bodyFromForm({ ...form, monthly: "69,90", annual: "48,90" }, solo);
    expect("body" in priced && changesOf(priced.body, solo)).toEqual({ monthlyPriceCents: 6990, annualMonthlyCents: 4890 });
  });

  it("points at the wrong fields", () => {
    const result = bodyFromForm({ ...formFromPlan(null), slug: "Novo", name: "X", monthly: "10,00", annual: "20,00", allowance: "" }, null);
    expect("errors" in result && result.errors).toEqual(["slug", "name", "annual", "allowance"]);
  });

  it("a new plan with empty limits gets unlimited companies and no daily limit", () => {
    const result = bodyFromForm({ ...formFromPlan(null), slug: "contador", name: "Contador", monthly: "199,90", annual: "149,90", allowance: "500", visibility: "unlisted" }, null);
    expect("body" in result && result.body).toMatchObject({ slug: "contador", monthlyPriceCents: 19990, maxActiveCompanies: 999999, dailyLimit: null, visibility: "unlisted" });
    expect("body" in result && "sortOrder" in result.body).toBe(false);
  });
});

describe("price list from the API", () => {
  it("accepts prices from R$ 0,01", () => {
    const tiny = bodyFromForm({ ...formFromPlan(null), slug: "teste", name: "Teste", monthly: "0,01", annual: "0,01", allowance: "1" }, null);
    expect("body" in tiny && tiny.body).toMatchObject({ monthlyPriceCents: 1, annualMonthlyCents: 1 });
    const zero = bodyFromForm({ ...formFromPlan(null), slug: "teste", name: "Teste", monthly: "0,00", annual: "0,00", allowance: "1" }, null);
    expect("errors" in zero && zero.errors).toEqual(["monthly", "annual"]);
  });

  it("joins the monthly and the annual quotes", () => {
    const quote = { slug: "solo", name: "Solo", monthlyAllowance: 100, basePriceCents: 5990, featured: true };
    expect(tiersFromQuotes([{ ...quote, monthlyEquivalentCents: 5990 }], [{ ...quote, monthlyEquivalentCents: 4190 }])).toEqual([
      { slug: "solo", name: "Solo", description: "", credits: 100, monthlyCents: 5990, annualMonthlyCents: 4190, maxCompanies: 999999, supportTier: "email", featured: true },
    ]);
  });
});
