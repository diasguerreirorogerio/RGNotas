/** One `plans` row as the catalog and Admin → Planos see it. */
export interface PlanCatalogRow {
  slug: string;
  name: string;
  description: string | null;
  /** Null on a row never priced in the admin: the built-in price applies. */
  monthlyPriceCents: number | null;
  annualMonthlyCents: number | null;
  monthlyCreditAllowance: number;
  maxActiveCompanies: number;
  dailyLimit: number | null;
  supportTier: string;
  active: boolean;
  sellable: boolean;
  visibility: string;
  featured: boolean;
  sortOrder: number;
  priceVersion: number;
}

export type PlanCatalogChanges = Partial<Omit<PlanCatalogRow, 'slug'>>;

export abstract class PlanCatalogRepository {
  abstract list(): Promise<PlanCatalogRow[]>;
  abstract find(slug: string): Promise<PlanCatalogRow | null>;
  /** False when the slug already exists. */
  abstract insert(row: PlanCatalogRow): Promise<boolean>;
  abstract update(slug: string, changes: PlanCatalogChanges): Promise<void>;
}
