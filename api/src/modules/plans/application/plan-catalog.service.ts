import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  PlanCatalogRepository,
  type PlanCatalogRow,
} from '../domain/plan-catalog.repository';
import type { SupportTier } from '../domain/plan';
import {
  DEFAULT_CATALOG,
  NOT_FOR_SALE_SLUGS,
  setPlanCatalog,
  type CatalogPlan,
} from '../domain/plan-catalog';

/** Other processes (worker, other API replicas) pick a change up within this time. */
const REFRESH_MS = 30_000;

/** One `plans` row as the catalog sees it; null when it is not a plan for sale (or legacy). */
export function toCatalogPlan(row: PlanCatalogRow): CatalogPlan | null {
  if (NOT_FOR_SALE_SLUGS.has(row.slug)) return null;
  const builtIn = DEFAULT_CATALOG.find((p) => p.slug === row.slug);
  // A row never edited in the admin (a new database seeded before the catalog existed) sells
  // at the built-in prices; a row with no price and no built-in entry is a retired legacy plan.
  if (row.monthlyPriceCents === null) {
    if (!builtIn) return null;
    return {
      ...builtIn,
      name: row.name,
      description: row.description ?? builtIn.description,
      allowance: row.monthlyCreditAllowance,
      maxCompanies: row.maxActiveCompanies,
      dailyLimit: row.dailyLimit,
      support: row.supportTier as SupportTier,
    };
  }
  return {
    slug: row.slug,
    name: row.name,
    description: row.description ?? '',
    monthlyPriceCents: row.monthlyPriceCents,
    annualMonthlyCents: row.annualMonthlyCents ?? row.monthlyPriceCents,
    allowance: row.monthlyCreditAllowance,
    maxCompanies: row.maxActiveCompanies,
    dailyLimit: row.dailyLimit,
    support: row.supportTier as SupportTier,
    sellable: row.sellable && row.active,
    visibility: row.visibility === 'unlisted' ? 'unlisted' : 'public',
    featured: row.featured,
    sortOrder: row.sortOrder,
    priceVersion: row.priceVersion,
  };
}

/**
 * Keeps this process's plan catalog (prices, sale state, order) in step with the `plans` table:
 * read at start, every 30 s, and right after Admin → Planos saves. Never throws: a database
 * problem keeps the last good catalog.
 */
@Injectable()
export class PlanCatalogService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlanCatalogService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly plans: PlanCatalogRepository) {}

  async onModuleInit(): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async refresh(): Promise<void> {
    try {
      const rows = await this.plans.list();
      const catalog = rows
        .map(toCatalogPlan)
        .filter((p): p is CatalogPlan => p !== null);
      // An empty table (first boot, before the seeder) keeps the built-in catalog.
      if (catalog.length > 0) setPlanCatalog(catalog);
    } catch (error) {
      this.logger.error({
        event: 'plan_catalog_refresh_failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
