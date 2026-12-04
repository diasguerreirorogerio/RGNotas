/**
 * Plan catalog: the paid plans Admin → Planos sells (`GET /v1/plans`). The built-in list below is
 * only the fallback while the API cannot be read. Server-safe: no "use client".
 */

export type PlanSlug = string;
export type BillingCycle = "monthly" | "annual";
export type SupportTier = "community" | "email" | "priority";

export interface PlanTier {
  slug: PlanSlug;
  name: string;
  description: string;
  /** Notes included every month. */
  credits: number;
  /** Full monthly price, in cents. */
  monthlyCents: number;
  /** Price per month when paying the year at once, in cents. */
  annualMonthlyCents: number;
  maxCompanies: number;
  supportTier: SupportTier;
  /** Highlighted on the price list ("Mais popular"). */
  featured: boolean;
}

/** Companies at or above this are shown as "unlimited". */
export const UNLIMITED_COMPANIES = 999_999;

const tier = (slug: string, name: string, credits: number, monthlyCents: number, annualMonthlyCents: number, supportTier: SupportTier, featured = false): PlanTier => ({
  slug,
  name,
  description: "",
  credits,
  monthlyCents,
  annualMonthlyCents,
  maxCompanies: UNLIMITED_COMPANIES,
  supportTier,
  featured,
});

/** Fallback when the catalog cannot be read: the prices the platform started with. */
export const DEFAULT_PLANS: PlanTier[] = [
  tier("solo", "Solo", 100, 5990, 4190, "email"),
  tier("equipe", "Equipe", 250, 11990, 8390, "email", true),
  tier("empresa", "Empresa", 600, 23990, 16790, "priority"),
  tier("escala", "Escala", 1200, 39990, 27990, "priority"),
];

/** A price quote of `GET /v1/plans` (one cycle). */
export interface CatalogQuote {
  slug: string;
  name: string;
  description?: string;
  monthlyAllowance: number;
  maxActiveCompanies?: number;
  supportTier?: SupportTier;
  featured?: boolean;
  basePriceCents: number;
  monthlyEquivalentCents: number;
}

/** The monthly and the annual quotes of the same plans, joined into tiers (API order kept). */
export function tiersFromQuotes(monthly: CatalogQuote[], annual: CatalogQuote[]): PlanTier[] {
  const annualBySlug = new Map(annual.map((q) => [q.slug, q]));
  return monthly.map((q) => ({
    slug: q.slug,
    name: q.name,
    description: q.description ?? "",
    credits: q.monthlyAllowance,
    monthlyCents: q.basePriceCents,
    annualMonthlyCents: annualBySlug.get(q.slug)?.monthlyEquivalentCents ?? q.basePriceCents,
    maxCompanies: q.maxActiveCompanies ?? UNLIMITED_COMPANIES,
    supportTier: q.supportTier ?? "email",
    featured: q.featured ?? false,
  }));
}

/** One-off notes: R$ 0,99 each, at least 3 per purchase. */
export const AVULSO_UNIT_CENTS = 99;
export const AVULSO_MIN_UNITS = 3;
export const MAX_CALCULATOR_NOTES = 1_000_000;

/** Price per month in the chosen cycle. */
export const perMonthCents = (plan: PlanTier, cycle: BillingCycle): number =>
  cycle === "annual" ? plan.annualMonthlyCents : plan.monthlyCents;

/** What the customer pays at once: the month, or twelve of them. */
export const chargeTotalCents = (plan: PlanTier, cycle: BillingCycle): number =>
  cycle === "annual" ? plan.annualMonthlyCents * 12 : plan.monthlyCents;

/** Whole percent the annual cycle saves on the best plan (shown on the cycle toggle). */
export function annualSavingPercent(plans: PlanTier[]): number {
  const best = Math.max(0, ...plans.map((p) => (p.monthlyCents > 0 ? 1 - p.annualMonthlyCents / p.monthlyCents : 0)));
  return Math.round(best * 100);
}

export interface NotesOption {
  /** null = no plan, avulso notes only. */
  planSlug: PlanSlug | null;
  avulsoUnits: number;
  totalCents: number;
}

/** Cheapest way to get N notes a month. Mirrors PricingService.recommendForNotes. */
export function recommendForNotes(
  notes: number,
  cycle: BillingCycle,
  plans: PlanTier[] = DEFAULT_PLANS,
): { option: NotesOption; alternatives: NotesOption[] } | null {
  if (!Number.isInteger(notes) || notes < 1 || notes > MAX_CALCULATOR_NOTES) return null;
  // Avulso notes are sold in lots of at least AVULSO_MIN_UNITS.
  const buyable = (units: number) => (units === 0 ? 0 : Math.max(AVULSO_MIN_UNITS, units));
  const options: NotesOption[] = [
    { planSlug: null, avulsoUnits: buyable(notes), totalCents: buyable(notes) * AVULSO_UNIT_CENTS },
    ...plans.map((plan) => {
      const avulsoUnits = buyable(Math.max(0, notes - plan.credits));
      return { planSlug: plan.slug, avulsoUnits, totalCents: perMonthCents(plan, cycle) + avulsoUnits * AVULSO_UNIT_CENTS };
    }),
  ].sort((a, b) => a.totalCents - b.totalCents);
  return { option: options[0], alternatives: options.slice(1, 4) };
}
