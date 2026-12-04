"use client";

import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { plans as plansApi } from "@/lib/api";
import { DEFAULT_PLANS, tiersFromQuotes, type PlanTier } from "@/lib/plans-catalog";

/** The price list handed down by a server page (the landing reads it at render time). */
const PlansContext = createContext<PlanTier[] | null>(null);

export function PlansProvider({ plans, children }: { plans: PlanTier[]; children: ReactNode }) {
  return <PlansContext.Provider value={plans}>{children}</PlansContext.Provider>;
}

/* ── Dashboard: one fetch per page load, shared by every component ── */

let listed: PlanTier[] | null = null;
/** Plans read one by one: sold by link only, or retired but still paid by this account. */
const single = new Map<string, PlanTier | null>();
let loading: Promise<void> | null = null;
let listDone = false;
const listeners = new Set<() => void>();
let version = 0;
const notify = () => {
  version++;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => version;

function loadList(): void {
  if (listed || loading) return;
  loading = Promise.all([plansApi.list("monthly", { limit: 100 }), plansApi.list("annual", { limit: 100 })])
    .then(([monthly, annual]) => {
      if (monthly.items.length > 0) listed = tiersFromQuotes(monthly.items, annual.items);
    })
    .catch(() => undefined)
    .finally(() => {
      listDone = true;
      notify();
    });
}

function loadOne(slug: string): void {
  if (single.has(slug)) return;
  single.set(slug, null);
  void Promise.all([plansApi.get(slug, "monthly"), plansApi.get(slug, "annual")])
    .then(([monthly, annual]) => {
      single.set(slug, tiersFromQuotes([monthly], [annual])[0] ?? null);
      notify();
    })
    .catch(() => undefined);
}

/** Test hook: forget what was loaded. */
export function resetPlanStore(): void {
  listed = null;
  loading = null;
  listDone = false;
  single.clear();
  notify();
}

/** The public price list: from the server page when there is one, otherwise loaded from the API. */
export function usePlans(): PlanTier[] {
  const provided = useContext(PlansContext);
  useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (!provided) loadList();
  }, [provided]);
  return provided ?? listed ?? DEFAULT_PLANS;
}

/**
 * One plan by slug: from the price list, or read on its own (an unlisted plan opened by link, or a
 * retired plan the account still pays). Undefined while it loads or when it does not exist.
 */
export function usePlan(slug: string | null | undefined): PlanTier | undefined {
  const provided = useContext(PlansContext);
  const plans = usePlans();
  const inList = slug ? plans.find((p) => p.slug === slug) : undefined;
  // Wait for the list first: most plans are in it.
  const needsFetch = !!slug && !inList && slug !== "free" && slug !== "self-hosted" && (provided !== null || listDone);
  useEffect(() => {
    if (needsFetch && slug) loadOne(slug);
  }, [needsFetch, slug]);
  return inList ?? (slug ? (single.get(slug) ?? undefined) : undefined);
}
