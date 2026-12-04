import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface CatalogEntry {
  slug: string;
  monthlyAllowance: number;
  basePriceCents: number;
  annualMonthlyCents: number;
}

/**
 * Reads the built-in catalog of the API (DEFAULT_CATALOG, used until Admin → Planos changes it)
 * straight from its source, so the site fallback test fails if a price or quota diverges.
 */
export function readPricingCatalog(): CatalogEntry[] {
  const source = readFileSync(join(__dirname, "..", "..", "..", "api", "src", "modules", "plans", "domain", "plan-catalog.ts"), "utf8");
  const catalog = source.slice(source.indexOf("DEFAULT_CATALOG"));
  // plan(slug, name, description, monthly, annual, allowance, support, order[, featured])
  const entries = [...catalog.matchAll(/plan\(\s*'([a-z-]+)',\s*'[^']*',\s*'[^']*',\s*(\d+),\s*(\d+),\s*(\d+),/g)];
  return entries.map(([, slug, base, annual, allowance]) => ({
    slug,
    monthlyAllowance: Number(allowance),
    basePriceCents: Number(base),
    annualMonthlyCents: Number(annual),
  }));
}
