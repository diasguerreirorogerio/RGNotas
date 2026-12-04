import { DEFAULT_PLANS, tiersFromQuotes, type CatalogQuote, type PlanTier } from "@/lib/plans-catalog";

async function quotes(base: string, cycle: "monthly" | "annual"): Promise<CatalogQuote[] | null> {
  const response = await fetch(new URL(`/v1/plans?cycle=${cycle}&limit=100`, base), {
    headers: { accept: "application/json" },
    next: { revalidate: 60 },
    signal: AbortSignal.timeout(3_000),
  } as RequestInit);
  if (!response.ok) return null;
  const body = (await response.json()) as { data?: unknown };
  return Array.isArray(body.data) ? (body.data as CatalogQuote[]) : null;
}

/** Server-side read of the price list, cached for about 60 seconds. Never throws. */
export async function fetchPlanCatalog(): Promise<PlanTier[]> {
  // Same address the dashboard proxy uses to reach the API.
  const base = process.env.API_BASE_URL || (process.env.NODE_ENV !== "production" ? "http://localhost:3000" : undefined);
  if (!base) return DEFAULT_PLANS;
  try {
    const [monthly, annual] = await Promise.all([quotes(base, "monthly"), quotes(base, "annual")]);
    if (!monthly || !annual || monthly.length === 0) return DEFAULT_PLANS;
    return tiersFromQuotes(monthly, annual);
  } catch {
    return DEFAULT_PLANS;
  }
}
