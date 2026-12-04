import type { PlanCatalogRow } from '../domain/plan-catalog.repository';
import {
  catalogPlan,
  planCatalog,
  resetPlanCatalog,
} from '../domain/plan-catalog';
import { PlanCatalogService, toCatalogPlan } from './plan-catalog.service';

const row = (
  slug: string,
  over: Partial<PlanCatalogRow> = {},
): PlanCatalogRow => ({
  slug,
  name: 'Nome',
  description: null,
  monthlyPriceCents: 1000,
  annualMonthlyCents: 800,
  monthlyCreditAllowance: 10,
  maxActiveCompanies: 3,
  dailyLimit: 50,
  supportTier: 'email',
  active: true,
  sellable: true,
  visibility: 'public',
  featured: false,
  sortOrder: 1,
  priceVersion: 1,
  ...over,
});

afterEach(() => resetPlanCatalog());

describe('toCatalogPlan', () => {
  it('leaves the placeholders out', () => {
    expect(toCatalogPlan(row('free'))).toBeNull();
    expect(toCatalogPlan(row('self-hosted'))).toBeNull();
  });

  it('a never-priced built-in row sells at the built-in price with its own limits', () => {
    expect(
      toCatalogPlan(
        row('solo', {
          monthlyPriceCents: null,
          annualMonthlyCents: null,
          sellable: false,
        }),
      ),
    ).toMatchObject({
      monthlyPriceCents: 5990,
      sellable: true,
      maxCompanies: 3,
      dailyLimit: 50,
    });
  });

  it('a legacy row without price is not in the catalog', () => {
    expect(
      toCatalogPlan(row('volume', { monthlyPriceCents: null })),
    ).toBeNull();
  });

  it('an inactive row is off sale', () => {
    expect(toCatalogPlan(row('extra', { active: false }))?.sellable).toBe(
      false,
    );
  });
});

describe('PlanCatalogService', () => {
  it('loads the table, sorted, and keeps the last catalog on a failure', async () => {
    const repo = {
      list: jest
        .fn()
        .mockResolvedValueOnce([
          row('b', { sortOrder: 2 }),
          row('a', { sortOrder: 1 }),
        ])
        .mockRejectedValueOnce(new Error('down')),
    };
    const service = new PlanCatalogService(repo as never);
    await service.refresh();
    expect(planCatalog().map((p) => p.slug)).toEqual(['a', 'b']);
    await service.refresh();
    expect(catalogPlan('a')).toBeDefined();
  });

  it('an empty table keeps the built-in catalog', async () => {
    const service = new PlanCatalogService({
      list: jest.fn().mockResolvedValue([]),
    } as never);
    await service.refresh();
    expect(catalogPlan('solo')?.monthlyPriceCents).toBe(5990);
  });
});
