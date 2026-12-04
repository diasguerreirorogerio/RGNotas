import { Injectable } from '@nestjs/common';
import type {
  PlanSlug,
  PaidPlanSlug,
  BillingCycle,
  SupportTier,
} from '../domain/plan';
import {
  catalogPlan,
  isCatalogPlan,
  isSellablePlan,
  planCatalog,
} from '../domain/plan-catalog';
import {
  AVULSO_MIN_UNITS,
  AVULSO_UNIT_CENTS,
} from '@/modules/credits/domain/avulso';

export interface PriceQuote {
  slug: PlanSlug;
  name: string;
  description: string;
  monthlyAllowance: number;
  maxActiveCompanies: number;
  supportTier: SupportTier;
  /** Highlighted on the price list ("Mais popular"). */
  featured: boolean;
  /** Full monthly price. */
  basePriceCents: number;
  /** Price per month in the chosen cycle (annual is discounted). */
  monthlyEquivalentCents: number;
  /** What the customer pays at once for the chosen cycle. */
  chargeTotalCents: number;
  currency: 'BRL';
}

export interface NotesOption {
  /** null = no plan, avulso notes only. */
  planSlug: PaidPlanSlug | null;
  avulsoUnits: number;
  /** Cost per month in the chosen cycle. */
  totalCents: number;
}

export const MAX_RECOMMEND_NOTES = 1_000_000;

/** The prices a workspace bought its plan at: kept when Admin → Planos changes the catalog. */
export interface PriceLock {
  monthlyCents: number | null;
  annualMonthlyCents: number | null;
}

/** The paid plans of the price list, in the admin's order (kept for callers that list them). */
export function paidPlanSlugs(): string[] {
  return planCatalog()
    .filter((p) => p.sellable && p.visibility === 'public')
    .map((p) => p.slug);
}

@Injectable()
export class PricingService {
  /** A paid plan of the catalog, on sale or retired; false for the no-plan placeholder. */
  isPaidPlan(slug: string): boolean {
    return isCatalogPlan(slug);
  }

  /** Can be bought now (listed or by direct link). */
  isSellable(slug: string): boolean {
    return isSellablePlan(slug);
  }

  /** Monthly price of a plan, or 0 when it is not in the catalog. */
  monthlyPriceCents(slug: string): number {
    return this.isPaidPlan(slug)
      ? (catalogPlan(slug)?.monthlyPriceCents ?? 0)
      : 0;
  }

  /**
   * What a plan costs in a cycle. `lock`: the prices this workspace bought the plan at; a renewal
   * of the same plan never costs more than that (a lower new price is passed on).
   */
  calculateQuote(
    planSlug: PlanSlug,
    cycle: BillingCycle,
    lock?: PriceLock | null,
  ): PriceQuote {
    const entry = isCatalogPlan(planSlug) ? catalogPlan(planSlug) : undefined;
    if (!entry) throw new Error(`Unknown plan: ${planSlug}`);
    if (cycle !== 'monthly' && cycle !== 'annual')
      throw new Error(`Unsupported billing cycle: ${String(cycle)}`);
    const keep = (current: number, locked: number | null | undefined) =>
      typeof locked === 'number' && locked > 0
        ? Math.min(current, locked)
        : current;
    const base = keep(entry.monthlyPriceCents, lock?.monthlyCents);
    const monthlyEquivalent =
      cycle === 'annual'
        ? keep(entry.annualMonthlyCents, lock?.annualMonthlyCents)
        : base;
    return {
      slug: planSlug,
      name: entry.name,
      description: entry.description,
      monthlyAllowance: entry.allowance,
      maxActiveCompanies: entry.maxCompanies,
      supportTier: entry.support,
      featured: entry.featured,
      basePriceCents: base,
      monthlyEquivalentCents: monthlyEquivalent,
      chargeTotalCents:
        cycle === 'annual' ? monthlyEquivalent * 12 : monthlyEquivalent,
      currency: 'BRL',
    };
  }

  /** Cheapest way to get N notes a month: a plan, a plan plus avulso notes, or avulso only. */
  recommendForNotes(
    notesPerMonth: number,
    cycle: BillingCycle,
  ): { option: NotesOption; alternatives: NotesOption[] } {
    if (
      !Number.isInteger(notesPerMonth) ||
      notesPerMonth < 1 ||
      notesPerMonth > MAX_RECOMMEND_NOTES
    )
      throw new Error(
        `notes must be a whole number between 1 and ${MAX_RECOMMEND_NOTES}`,
      );
    // Avulso notes are sold in lots of at least AVULSO_MIN_UNITS.
    const buyable = (units: number) =>
      units === 0 ? 0 : Math.max(AVULSO_MIN_UNITS, units);
    const options: NotesOption[] = [
      {
        planSlug: null,
        avulsoUnits: buyable(notesPerMonth),
        totalCents: buyable(notesPerMonth) * AVULSO_UNIT_CENTS,
      },
      ...paidPlanSlugs().map((slug) => {
        const quote = this.calculateQuote(slug, cycle);
        const avulsoUnits = buyable(
          Math.max(0, notesPerMonth - quote.monthlyAllowance),
        );
        return {
          planSlug: slug,
          avulsoUnits,
          totalCents:
            quote.monthlyEquivalentCents + avulsoUnits * AVULSO_UNIT_CENTS,
        };
      }),
    ].sort((a, b) => a.totalCents - b.totalCents);
    return { option: options[0], alternatives: options.slice(1, 4) };
  }

  /** The public price list: plans on sale and listed, in the admin's order. */
  listAllQuotes(cycle: BillingCycle): PriceQuote[] {
    return paidPlanSlugs().map((slug) => this.calculateQuote(slug, cycle));
  }

  /** Every plan on sale, listed or by link (the card prices are created for these). */
  listSellableQuotes(cycle: BillingCycle): PriceQuote[] {
    return planCatalog()
      .filter((p) => isSellablePlan(p.slug))
      .map((p) => this.calculateQuote(p.slug, cycle));
  }
}
