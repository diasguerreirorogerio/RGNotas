import type { PlanCreateBody, PlanEditBody, PlatformPlan } from "@/lib/platform-admin";

/** "59,90", "59.90", "R$ 1.234,56" → 5990; null when it is not a price. */
export function parseBrlCents(text: string): number | null {
  const clean = text.replace(/[R$\s]/g, "");
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(clean)) return null;
  const normalized = /,\d{1,2}$/.test(clean) ? clean.replace(/\./g, "").replace(",", ".") : clean.replace(/,/g, "");
  const cents = Math.round(Number(normalized) * 100);
  return Number.isFinite(cents) ? cents : null;
}

/** 5990 → "59,90" (for an input). */
export const centsToInput = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2).replace(".", ","));

/** Whole percent the annual month saves on the monthly price. */
export function discountPercent(monthly: number | null, annual: number | null): number {
  if (!monthly || annual === null || monthly <= 0) return 0;
  return Math.max(0, Math.round((1 - annual / monthly) * 100));
}

export interface PlanFormState {
  slug: string;
  name: string;
  description: string;
  monthly: string;
  annual: string;
  allowance: string;
  companies: string;
  /** Empty: no daily limit. */
  dailyLimit: string;
  supportTier: PlatformPlan["supportTier"];
  sellable: boolean;
  visibility: PlatformPlan["visibility"];
  featured: boolean;
  sortOrder: string;
}

export const UNLIMITED_COMPANIES = 999_999;

export function formFromPlan(plan: PlatformPlan | null): PlanFormState {
  if (!plan)
    return { slug: "", name: "", description: "", monthly: "", annual: "", allowance: "", companies: "", dailyLimit: "", supportTier: "email", sellable: true, visibility: "public", featured: false, sortOrder: "" };
  return {
    slug: plan.slug,
    name: plan.name,
    description: plan.description,
    monthly: centsToInput(plan.monthlyPriceCents),
    annual: centsToInput(plan.annualMonthlyCents),
    allowance: String(plan.allowance),
    companies: plan.maxActiveCompanies >= UNLIMITED_COMPANIES ? "" : String(plan.maxActiveCompanies),
    dailyLimit: plan.dailyLimit === null ? "" : String(plan.dailyLimit),
    supportTier: plan.supportTier,
    sellable: plan.sellable,
    visibility: plan.visibility,
    featured: plan.featured,
    sortOrder: String(plan.sortOrder),
  };
}

export type PlanFormError = "slug" | "name" | "monthly" | "annual" | "allowance" | "companies" | "dailyLimit" | "sortOrder";

const wholeNumber = (text: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= min && n <= max ? n : null;
};

/** The body to send, or the fields that are wrong. `original`: null when creating a plan. */
export function bodyFromForm(form: PlanFormState, original: PlatformPlan | null): { body: PlanCreateBody } | { errors: PlanFormError[] } {
  const errors: PlanFormError[] = [];
  const monthly = parseBrlCents(form.monthly);
  const annual = parseBrlCents(form.annual);
  const allowance = wholeNumber(form.allowance, 0, 1_000_000);
  const companies = form.companies.trim() === "" ? UNLIMITED_COMPANIES : wholeNumber(form.companies, 1, UNLIMITED_COMPANIES);
  const dailyLimit = form.dailyLimit.trim() === "" ? null : wholeNumber(form.dailyLimit, 1, 1_000_000);
  const sortOrder = form.sortOrder.trim() === "" ? undefined : wholeNumber(form.sortOrder, 0, 100_000);
  if (!original && !/^[a-z][a-z0-9-]{1,19}$/.test(form.slug)) errors.push("slug");
  if (form.name.trim().length < 2 || form.name.trim().length > 50) errors.push("name");
  if (monthly === null || monthly < 100 || monthly > 10_000_000) errors.push("monthly");
  if (annual === null || annual < 100 || (monthly !== null && annual > monthly)) errors.push("annual");
  if (allowance === null) errors.push("allowance");
  if (companies === null) errors.push("companies");
  if (form.dailyLimit.trim() !== "" && dailyLimit === null) errors.push("dailyLimit");
  if (sortOrder === null) errors.push("sortOrder");
  if (errors.length > 0) return { errors };
  return {
    body: {
      slug: form.slug,
      name: form.name.trim(),
      description: form.description.trim(),
      monthlyPriceCents: monthly!,
      annualMonthlyCents: annual!,
      allowance: allowance!,
      maxActiveCompanies: companies!,
      dailyLimit,
      supportTier: form.supportTier,
      sellable: form.sellable,
      visibility: form.visibility,
      featured: form.featured,
      ...(sortOrder === undefined ? {} : { sortOrder: sortOrder! }),
    },
  };
}

/** Only what changed, for an edit (the API keeps the rest). */
export function changesOf(body: PlanCreateBody, original: PlatformPlan): PlanEditBody {
  const before: Record<string, unknown> = {
    name: original.name,
    description: original.description,
    monthlyPriceCents: original.monthlyPriceCents,
    annualMonthlyCents: original.annualMonthlyCents,
    allowance: original.allowance,
    maxActiveCompanies: original.maxActiveCompanies,
    dailyLimit: original.dailyLimit,
    supportTier: original.supportTier,
    sellable: original.sellable,
    visibility: original.visibility,
    featured: original.featured,
    sortOrder: original.sortOrder,
  };
  const changes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) if (key !== "slug" && key in before && before[key] !== value) changes[key] = value;
  return changes as PlanEditBody;
}
