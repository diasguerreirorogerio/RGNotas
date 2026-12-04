import type { SupportTier } from './plan';

/** A plan as it is sold: Admin → Planos edits these values (stored in `plans`). */
export interface CatalogPlan {
  slug: string;
  name: string;
  description: string;
  /** Full monthly price. */
  monthlyPriceCents: number;
  /** Price per month when the year is paid at once. */
  annualMonthlyCents: number;
  /** Notes included every month. */
  allowance: number;
  maxCompanies: number;
  dailyLimit: number | null;
  support: SupportTier;
  /** Can be bought now. Off: it keeps its subscribers until they change. */
  sellable: boolean;
  /** `unlisted`: on sale through a direct link only, not on the price list. */
  visibility: 'public' | 'unlisted';
  featured: boolean;
  sortOrder: number;
  /** Raised on each monthly price change: the card price is created again. */
  priceVersion: number;
}

/** Placeholders that are never sold: no plan (`free`) and the self-hosted plan. */
export const NOT_FOR_SALE_SLUGS = new Set(['free', 'self-hosted']);

const plan = (
  slug: string,
  name: string,
  description: string,
  monthlyPriceCents: number,
  annualMonthlyCents: number,
  allowance: number,
  support: SupportTier,
  sortOrder: number,
  featured = false,
): CatalogPlan => ({
  slug,
  name,
  description,
  monthlyPriceCents,
  annualMonthlyCents,
  allowance,
  maxCompanies: 999999,
  dailyLimit: null,
  support,
  sellable: true,
  visibility: 'public',
  featured,
  sortOrder,
  priceVersion: 1,
});

/** The catalog before anything is read from the database (and the one the tests use). */
export const DEFAULT_CATALOG: readonly CatalogPlan[] = [
  plan(
    'solo',
    'Solo',
    'Para quem emite poucas notas por mês',
    5990,
    4190,
    100,
    'email',
    10,
  ),
  plan(
    'equipe',
    'Equipe',
    'Para equipes com volume moderado',
    11990,
    8390,
    250,
    'email',
    20,
    true,
  ),
  plan(
    'empresa',
    'Empresa',
    'Para empresas com volume alto',
    23990,
    16790,
    600,
    'priority',
    30,
  ),
  plan(
    'escala',
    'Escala',
    'Para alto volume de emissão',
    39990,
    27990,
    1200,
    'priority',
    40,
  ),
];

let current: readonly CatalogPlan[] = DEFAULT_CATALOG;

/**
 * The catalog of this process. PlanCatalogService keeps it in step with the database (every 30 s
 * and right after an admin change), so every PricingService instance reads the same prices
 * synchronously.
 */
export function planCatalog(): readonly CatalogPlan[] {
  return current;
}

export function setPlanCatalog(plans: readonly CatalogPlan[]): void {
  current = [...plans].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug),
  );
}

export function resetPlanCatalog(): void {
  current = DEFAULT_CATALOG;
}

/** Any plan of the catalog, on sale or not (a retired plan still has subscribers). */
export function catalogPlan(slug: string): CatalogPlan | undefined {
  return current.find((p) => p.slug === slug);
}

/** A paid plan of the catalog (on sale or retired); false for the placeholders. */
export function isCatalogPlan(slug: string): boolean {
  return !NOT_FOR_SALE_SLUGS.has(slug) && catalogPlan(slug) !== undefined;
}

/** Can be bought now (on sale, listed or by link). */
export function isSellablePlan(slug: string): boolean {
  const found = catalogPlan(slug);
  return !!found && found.sellable && found.monthlyPriceCents > 0;
}

/** Slugs a new plan may use: lower-case letters, digits and hyphens, 2 to 20 characters. */
export const PLAN_SLUG_PATTERN = /^[a-z][a-z0-9-]{1,19}$/;
