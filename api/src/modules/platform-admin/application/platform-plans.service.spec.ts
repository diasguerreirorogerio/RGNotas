import { HttpException } from '@nestjs/common';
import type { PlanCatalogRow } from '@/modules/plans/domain/plan-catalog.repository';
import {
  catalogPlan,
  resetPlanCatalog,
  setPlanCatalog,
} from '@/modules/plans/domain/plan-catalog';
import { toCatalogPlan } from '@/modules/plans/application/plan-catalog.service';
import type { PlatformAuditInput } from '../infra/platform-admin-audit.repository';
import { PlatformPlansService } from './platform-plans.service';

const actor = {
  authUserId: '33333333-3333-4333-8333-333333333333',
  email: 'admin@example.com',
  ipHash: 'hash',
};

const row = (
  slug: string,
  over: Partial<PlanCatalogRow> = {},
): PlanCatalogRow => ({
  slug,
  name: slug[0].toUpperCase() + slug.slice(1),
  description: null,
  monthlyPriceCents: 5990,
  annualMonthlyCents: 4190,
  monthlyCreditAllowance: 100,
  maxActiveCompanies: 999999,
  dailyLimit: null,
  supportTier: 'email',
  active: true,
  sellable: true,
  visibility: 'public',
  featured: false,
  sortOrder: 10,
  priceVersion: 1,
  ...over,
});

function build(rows: PlanCatalogRow[], stripe = 'updated') {
  const table = new Map(rows.map((r) => [r.slug, { ...r }]));
  const audits: PlatformAuditInput[] = [];
  const repo = {
    list: jest.fn(async () => [...table.values()].map((r) => ({ ...r }))),
    find: jest.fn(async (slug: string) =>
      table.has(slug) ? { ...table.get(slug)! } : null,
    ),
    insert: jest.fn(async (r: PlanCatalogRow) => {
      if (table.has(r.slug)) return false;
      table.set(r.slug, { ...r });
      return true;
    }),
    update: jest.fn(async (slug: string, changes: Partial<PlanCatalogRow>) => {
      table.set(slug, { ...table.get(slug)!, ...changes });
    }),
  };
  const catalog = {
    refresh: jest.fn(async () => {
      setPlanCatalog(
        [...table.values()]
          .map(toCatalogPlan)
          .filter((p): p is NonNullable<typeof p> => p !== null),
      );
    }),
  };
  const stripeSetup = { provisionOne: jest.fn(async () => stripe) };
  const audit = {
    insert: jest.fn(async (input: PlatformAuditInput) => {
      audits.push(input);
    }),
  };
  const service = new PlatformPlansService(
    repo,
    catalog as never,
    stripeSetup as never,
    audit as never,
  );
  return { service, table, audits, repo, stripeSetup, catalog };
}

const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    const body = (error as HttpException).getResponse() as { code: string };
    return body.code;
  }
  throw new Error('expected a failure');
};

afterEach(() => resetPlanCatalog());

describe('PlatformPlansService', () => {
  it('lists the paid plans with subscribers, skipping the placeholders', async () => {
    const { service } = build([
      row('free', { monthlyPriceCents: null }),
      row('equipe', {
        sortOrder: 20,
        monthlyPriceCents: 11990,
        annualMonthlyCents: 8390,
      }),
      row('solo'),
    ]);
    const plans = await service.list(
      new Map([['solo', { total: 3, paying: 2, complimentary: 1 }]]),
    );
    expect(plans.map((p) => p.slug)).toEqual(['solo', 'equipe']);
    expect(plans[0].subscribers).toEqual({
      total: 3,
      paying: 2,
      complimentary: 1,
    });
    expect(plans[1].subscribers.total).toBe(0);
    expect(plans[0].annualDiscountPercent).toBe(30);
  });

  it('shows a never-priced built-in row at the built-in prices', async () => {
    const { service } = build([
      row('solo', {
        monthlyPriceCents: null,
        annualMonthlyCents: null,
        sellable: false,
      }),
      row('legado', { monthlyPriceCents: null, annualMonthlyCents: null }),
    ]);
    const [legado, solo] = (await service.list(new Map())).sort((a, b) =>
      a.slug.localeCompare(b.slug),
    );
    expect(solo).toMatchObject({ monthlyPriceCents: 5990, sellable: true });
    expect(legado).toMatchObject({ monthlyPriceCents: null, sellable: false });
  });

  it('changes the price: new version, catalog refreshed, Stripe asked, audit kept', async () => {
    const { service, table, audits, stripeSetup } = build([
      row('solo'),
      row('equipe', { sortOrder: 20 }),
    ]);
    const result = await service.update(
      actor,
      'solo',
      { monthlyPriceCents: 6990, annualMonthlyCents: 4890 },
      new Map(),
    );
    expect(result.stripe).toBe('updated');
    expect(result.plan).toMatchObject({
      monthlyPriceCents: 6990,
      priceVersion: 2,
    });
    expect(table.get('solo')).toMatchObject({
      monthlyPriceCents: 6990,
      priceVersion: 2,
    });
    expect(catalogPlan('solo')?.monthlyPriceCents).toBe(6990);
    expect(stripeSetup.provisionOne).toHaveBeenCalledWith('solo');
    expect(audits[0]).toMatchObject({
      action: 'plan_updated',
      success: true,
      payload: {
        slug: 'solo',
        before: { monthlyPriceCents: 5990, annualMonthlyCents: 4190 },
        after: { monthlyPriceCents: 6990, annualMonthlyCents: 4890 },
      },
    });
  });

  it('a description change does not touch Stripe', async () => {
    const { service, stripeSetup } = build([row('solo'), row('equipe')]);
    const result = await service.update(
      actor,
      'solo',
      { description: 'Novo' },
      new Map(),
    );
    expect(result.stripe).toBe('unchanged');
    expect(stripeSetup.provisionOne).not.toHaveBeenCalled();
  });

  it('retires a plan, but never the last one on the price list', async () => {
    const { service, table, audits } = build([row('solo'), row('equipe')]);
    const result = await service.update(
      actor,
      'solo',
      { sellable: false },
      new Map(),
    );
    expect(result.stripe).toBe('not_for_sale');
    expect(table.get('solo')?.sellable).toBe(false);
    expect(catalogPlan('solo')?.sellable).toBe(false);
    expect(
      await code(
        service.update(actor, 'equipe', { visibility: 'unlisted' }, new Map()),
      ),
    ).toBe('PLAN_LAST_ON_SALE');
    expect(audits.at(-1)).toMatchObject({
      success: false,
      payload: { error: 'PLAN_LAST_ON_SALE' },
    });
  });

  it('accepts prices from R$ 0,01, and nothing below', async () => {
    const { service } = build([row('solo')]);
    await service.update(
      actor,
      'solo',
      { monthlyPriceCents: 1, annualMonthlyCents: 1 },
      new Map(),
    );
    expect(
      await code(
        service.update(actor, 'solo', { annualMonthlyCents: 0 }, new Map()),
      ),
    ).toBe('PLAN_PRICE_INVALID');
  });

  it('rejects an annual month dearer than the monthly price', async () => {
    const { service } = build([row('solo')]);
    expect(
      await code(
        service.update(actor, 'solo', { annualMonthlyCents: 9990 }, new Map()),
      ),
    ).toBe('PLAN_PRICE_INVALID');
  });

  it('never edits the placeholders', async () => {
    const { service } = build([row('free')]);
    expect(
      await code(service.update(actor, 'free', { name: 'X' }, new Map())),
    ).toBe('PLAN_NOT_FOUND');
  });

  it('creates a plan after the last one, on sale, and provisions it', async () => {
    const { service, table, stripeSetup, audits } = build([
      row('solo'),
      row('equipe', { sortOrder: 20 }),
    ]);
    const result = await service.create(actor, {
      slug: 'contador',
      name: 'Contador',
      monthlyPriceCents: 19990,
      annualMonthlyCents: 14990,
      allowance: 500,
      visibility: 'unlisted',
    });
    expect(result.plan).toMatchObject({
      slug: 'contador',
      sortOrder: 30,
      sellable: true,
      visibility: 'unlisted',
    });
    expect(table.has('contador')).toBe(true);
    expect(catalogPlan('contador')?.visibility).toBe('unlisted');
    expect(stripeSetup.provisionOne).toHaveBeenCalledWith('contador');
    expect(audits[0]).toMatchObject({ action: 'plan_created', success: true });
  });

  it('refuses a taken or reserved slug', async () => {
    const { service } = build([row('solo')]);
    const base = {
      name: 'Solo 2',
      monthlyPriceCents: 1000,
      annualMonthlyCents: 900,
      allowance: 1,
    };
    expect(await code(service.create(actor, { ...base, slug: 'solo' }))).toBe(
      'PLAN_SLUG_TAKEN',
    );
    expect(await code(service.create(actor, { ...base, slug: 'free' }))).toBe(
      'PLAN_SLUG_INVALID',
    );
  });
});
