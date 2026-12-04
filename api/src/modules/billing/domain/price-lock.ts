import type { PriceLock } from '@/modules/plans/application/pricing.service';
import type { BillingState } from './billing.repository';

/**
 * The prices this workspace keeps when it pays its own plan again (a renewal); none for a
 * different plan, which is bought at today's catalog price.
 */
export function priceLockFor(
  billing: Pick<
    BillingState,
    'lockedMonthlyCents' | 'lockedAnnualMonthlyCents'
  > | null,
  currentPlanSlug: string,
  planSlug: string,
): PriceLock | null {
  if (!billing || currentPlanSlug !== planSlug) return null;
  const lock = {
    monthlyCents: billing.lockedMonthlyCents ?? null,
    annualMonthlyCents: billing.lockedAnnualMonthlyCents ?? null,
  };
  return lock.monthlyCents === null && lock.annualMonthlyCents === null
    ? null
    : lock;
}

/**
 * Same, read from the repository. Never fails a purchase: without the workspace state the price is
 * today's catalog price.
 */
export async function currentPriceLock(
  repository: {
    current(tenantId: string): Promise<{
      plan: { slug: string };
      billing: Pick<
        BillingState,
        'lockedMonthlyCents' | 'lockedAnnualMonthlyCents'
      > | null;
    }>;
  },
  tenantId: string,
  planSlug: string,
): Promise<PriceLock | null> {
  try {
    const { plan, billing } = await repository.current(tenantId);
    return priceLockFor(billing, plan.slug, planSlug);
  } catch {
    return null;
  }
}
