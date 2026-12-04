import { describe, expect, it } from "vitest";
import { bodyFromForm, editBody, formFromCoupon } from "@/lib/coupon-admin-form";

const base = formFromCoupon(null);

describe("coupon admin form", () => {
  it("builds a percent coupon in upper case with its limits", () => {
    const result = bodyFromForm({ ...base, code: "bemvindo10", value: "10", planSlugs: ["solo"], cycles: "annual", maxRedemptions: "50", expiresOn: "2027-01-31" });
    expect(result).toEqual({
      body: { code: "BEMVINDO10", description: null, percentOff: 10, amountOffCents: null, planSlugs: ["solo"], cycles: "annual", maxRedemptions: 50, expiresAt: "2027-01-31T23:59:59-03:00", active: true },
    });
  });

  it("builds a fixed amount in cents", () => {
    const result = bodyFromForm({ ...base, code: "MENOS50", kind: "amount", value: "50,00" });
    expect(result).toMatchObject({ body: { percentOff: null, amountOffCents: 5000, maxRedemptions: null, expiresAt: null } });
  });

  it("names what is wrong", () => {
    expect(bodyFromForm({ ...base, code: "AB", value: "95", maxRedemptions: "0" })).toEqual({ errors: ["code", "value", "maxRedemptions"] });
    expect(bodyFromForm({ ...base, code: "OK1", kind: "amount", value: "abc" })).toEqual({ errors: ["value"] });
  });

  it("reads a coupon back and never edits its code or discount", () => {
    const form = formFromCoupon({ id: "c", code: "MENOS50", description: "Parceiros", percentOff: null, amountOffCents: 5000, planSlugs: [], cycles: "any", maxRedemptions: null, expiresAt: "2027-02-01T02:59:59.000Z", active: false, redemptions: 3, createdAt: "2026-12-01T00:00:00Z" });
    expect(form).toMatchObject({ kind: "amount", value: "50,00", description: "Parceiros", expiresOn: "2027-01-31", active: false });
    const result = bodyFromForm(form);
    if ("errors" in result) throw new Error("unexpected");
    expect(Object.keys(editBody(result.body)).sort()).toEqual(["active", "cycles", "description", "expiresAt", "maxRedemptions", "planSlugs"]);
  });
});
