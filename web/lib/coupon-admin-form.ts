import type { CouponCreateBody, CouponEditBody, PlatformCoupon } from "./platform-admin";
import { parseBrlCents } from "./plan-admin-form";

/** Same rule as the API: letters, digits, hyphen, underscore; 3 to 30. */
export const COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,29}$/;

export interface CouponFormState {
  code: string;
  description: string;
  kind: "percent" | "amount";
  /** "10" or "50,00". */
  value: string;
  planSlugs: string[];
  cycles: PlatformCoupon["cycles"];
  maxRedemptions: string;
  /** yyyy-mm-dd, empty for no end. */
  expiresOn: string;
  active: boolean;
}

export type CouponFormError = "code" | "value" | "maxRedemptions" | "expiresOn";

/** The day (yyyy-mm-dd) an instant falls on in São Paulo. */
const saoPauloDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

export function formFromCoupon(coupon: PlatformCoupon | null): CouponFormState {
  if (!coupon)
    return { code: "", description: "", kind: "percent", value: "", planSlugs: [], cycles: "any", maxRedemptions: "", expiresOn: "", active: true };
  return {
    code: coupon.code,
    description: coupon.description ?? "",
    kind: coupon.percentOff !== null ? "percent" : "amount",
    value: coupon.percentOff !== null ? String(coupon.percentOff) : ((coupon.amountOffCents ?? 0) / 100).toFixed(2).replace(".", ","),
    planSlugs: coupon.planSlugs,
    cycles: coupon.cycles,
    maxRedemptions: coupon.maxRedemptions === null ? "" : String(coupon.maxRedemptions),
    expiresOn: coupon.expiresAt ? saoPauloDay(coupon.expiresAt) : "",
    active: coupon.active,
  };
}

/** The coupon stops working at the end of the chosen day (São Paulo time, UTC−3). */
export const expiryFromDate = (day: string) => `${day}T23:59:59-03:00`;

export function bodyFromForm(form: CouponFormState): { body: CouponCreateBody } | { errors: CouponFormError[] } {
  const errors: CouponFormError[] = [];
  const code = form.code.trim().toUpperCase();
  if (!COUPON_CODE_PATTERN.test(code)) errors.push("code");
  let percentOff: number | null = null;
  let amountOffCents: number | null = null;
  if (form.kind === "percent") {
    percentOff = /^\d{1,2}$/.test(form.value.trim()) ? Number(form.value.trim()) : NaN;
    if (!(percentOff >= 1 && percentOff <= 90)) errors.push("value");
  } else {
    amountOffCents = parseBrlCents(form.value);
    if (amountOffCents === null || amountOffCents < 1) errors.push("value");
  }
  const max = form.maxRedemptions.trim();
  if (max && !(/^\d+$/.test(max) && Number(max) >= 1)) errors.push("maxRedemptions");
  if (form.expiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(form.expiresOn)) errors.push("expiresOn");
  if (errors.length) return { errors };
  return {
    body: {
      code,
      description: form.description.trim() || null,
      percentOff,
      amountOffCents,
      planSlugs: form.planSlugs,
      cycles: form.cycles,
      maxRedemptions: max ? Number(max) : null,
      expiresAt: form.expiresOn ? expiryFromDate(form.expiresOn) : null,
      active: form.active,
    },
  };
}

/** What an edit sends: never the code or the discount, which do not change. */
export function editBody(body: CouponCreateBody): CouponEditBody {
  return {
    description: body.description,
    planSlugs: body.planSlugs,
    cycles: body.cycles,
    maxRedemptions: body.maxRedemptions,
    expiresAt: body.expiresAt,
    active: body.active,
  };
}
