import {
  DEFAULT_CATALOG,
  resetPlanCatalog,
  setPlanCatalog,
} from '../domain/plan-catalog';
import { PricingService } from './pricing.service';
import type { BillingCycle } from '../domain/plan';

describe('PricingService catalog', () => {
  const service = new PricingService();

  it.each([
    ['solo', 5990, 4190, 50280, 100],
    ['equipe', 11990, 8390, 100680, 250],
    ['empresa', 23990, 16790, 201480, 600],
    ['escala', 39990, 27990, 335880, 1200],
  ] as const)(
    'quotes %s monthly and annual in BRL',
    (slug, monthly, annualPerMonth, annualTotal, allowance) => {
      expect(service.calculateQuote(slug, 'monthly')).toMatchObject({
        slug,
        basePriceCents: monthly,
        monthlyEquivalentCents: monthly,
        chargeTotalCents: monthly,
        monthlyAllowance: allowance,
        currency: 'BRL',
      });
      expect(service.calculateQuote(slug, 'annual')).toMatchObject({
        slug,
        basePriceCents: monthly,
        monthlyEquivalentCents: annualPerMonth,
        chargeTotalCents: annualTotal,
        monthlyAllowance: allowance,
      });
    },
  );

  it('has no overage fields on a quote', () => {
    const quote = service.calculateQuote('solo', 'monthly');
    expect(quote).not.toHaveProperty('perCreditOverageCents');
    expect(quote).not.toHaveProperty('monthlyTotalCents');
  });

  it('rejects unknown plans and unknown cycles', () => {
    expect(() => service.calculateQuote('free', 'monthly')).toThrow(
      'Unknown plan',
    );
    expect(() =>
      service.calculateQuote('solo', 'weekly' as BillingCycle),
    ).toThrow('Unsupported billing cycle');
  });

  it('lists exactly the four plans for each cycle', () => {
    expect(service.listAllQuotes('monthly')).toHaveLength(4);
    expect(service.listAllQuotes('annual')).toHaveLength(4);
  });
});

describe('PricingService.recommendForNotes', () => {
  const service = new PricingService();

  it('picks the cheapest way to cover N notes per month', () => {
    // Equipe covers 250 notes for R$ 119,90; Solo + 150 avulsas costs R$ 208,40.
    expect(service.recommendForNotes(250, 'monthly').option).toEqual({
      planSlug: 'equipe',
      avulsoUnits: 0,
      totalCents: 11990,
    });
  });
  it('tops a small plan up with avulso notes when that is cheaper', () => {
    expect(service.recommendForNotes(110, 'monthly').option).toEqual({
      planSlug: 'solo',
      avulsoUnits: 10,
      totalCents: 6980,
    });
  });
  it('recommends avulso only (no plan) for a handful of notes', () => {
    expect(service.recommendForNotes(3, 'monthly').option).toEqual({
      planSlug: null,
      avulsoUnits: 3,
      totalCents: 297,
    });
  });
  it('uses the discounted per-month price in the annual cycle', () => {
    expect(service.recommendForNotes(250, 'annual').option).toEqual({
      planSlug: 'equipe',
      avulsoUnits: 0,
      totalCents: 8390,
    });
  });
  it('lists alternatives, cheapest first, without repeating the pick', () => {
    const result = service.recommendForNotes(250, 'monthly');
    const totals = result.alternatives.map((a) => a.totalCents);
    expect(totals).toEqual([...totals].sort((a, b) => a - b));
    expect(result.alternatives).not.toContainEqual(result.option);
    expect(result.alternatives.length).toBeGreaterThan(0);
  });
  it.each([0, -5, 2.5, Number.NaN, 1_000_001])('rejects %s notes', (notes) => {
    expect(() => service.recommendForNotes(notes, 'monthly')).toThrow(/notes/i);
  });
  it('never suggests fewer than 3 avulso notes (the purchase minimum)', () => {
    expect(service.recommendForNotes(101, 'monthly').option).toEqual({
      planSlug: 'solo',
      avulsoUnits: 3,
      totalCents: 5990 + 3 * 99,
    });
    expect(service.recommendForNotes(2, 'monthly').option).toEqual({
      planSlug: null,
      avulsoUnits: 3,
      totalCents: 297,
    });
    for (const n of [1, 2, 101, 102, 351])
      for (const o of [
        service.recommendForNotes(n, 'monthly').option,
        ...service.recommendForNotes(n, 'monthly').alternatives,
      ])
        expect(o.avulsoUnits === 0 || o.avulsoUnits >= 3).toBe(true);
  });
});

describe('PricingService with an edited catalog', () => {
  const service = new PricingService();
  afterEach(() => resetPlanCatalog());

  it('a renewal keeps the price the workspace bought, and passes on a lower one', () => {
    setPlanCatalog(
      DEFAULT_CATALOG.map((p) =>
        p.slug === 'solo'
          ? { ...p, monthlyPriceCents: 6990, annualMonthlyCents: 4890 }
          : p,
      ),
    );
    const lock = { monthlyCents: 5990, annualMonthlyCents: 4190 };
    expect(service.calculateQuote('solo', 'monthly').chargeTotalCents).toBe(
      6990,
    );
    expect(
      service.calculateQuote('solo', 'monthly', lock).chargeTotalCents,
    ).toBe(5990);
    expect(
      service.calculateQuote('solo', 'annual', lock).chargeTotalCents,
    ).toBe(4190 * 12);
    expect(
      service.calculateQuote('solo', 'monthly', {
        monthlyCents: 9990,
        annualMonthlyCents: null,
      }).chargeTotalCents,
    ).toBe(6990);
  });

  it('lists only public plans on sale, in the admin order; unlisted ones sell by link', () => {
    setPlanCatalog([
      ...DEFAULT_CATALOG.map((p) =>
        p.slug === 'escala' ? { ...p, sellable: false } : p,
      ),
      {
        ...DEFAULT_CATALOG[0],
        slug: 'contador',
        name: 'Contador',
        visibility: 'unlisted',
        sortOrder: 5,
      },
    ]);
    expect(service.listAllQuotes('monthly').map((q) => q.slug)).toEqual([
      'solo',
      'equipe',
      'empresa',
    ]);
    expect(service.listSellableQuotes('monthly').map((q) => q.slug)).toEqual([
      'contador',
      'solo',
      'equipe',
      'empresa',
    ]);
    expect(service.isSellable('escala')).toBe(false);
    expect(service.isPaidPlan('escala')).toBe(true);
    expect(service.calculateQuote('escala', 'monthly').basePriceCents).toBe(
      39990,
    );
  });
});
