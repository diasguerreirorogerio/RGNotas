import {
  isEmptyRule,
  priceRuleProblem,
  type PriceRuleInput,
} from './price-rule';

const empty: PriceRuleInput = {
  wholesalePrice: null,
  wholesaleMinQuantity: null,
  promoPrice: null,
  promoStartsOn: null,
  promoEndsOn: null,
};

describe('priceRuleProblem', () => {
  it('accepts atacado, promotion, both or none', () => {
    expect(priceRuleProblem(empty)).toBeNull();
    expect(
      priceRuleProblem({
        ...empty,
        wholesalePrice: '9.90',
        wholesaleMinQuantity: '12',
      }),
    ).toBeNull();
    expect(
      priceRuleProblem({
        ...empty,
        promoPrice: '7.50',
        promoStartsOn: '2026-12-20',
        promoEndsOn: '2026-12-20',
      }),
    ).toBeNull();
  });

  it('refuses half an atacado, half a promotion and a promotion that ends before it starts', () => {
    expect(priceRuleProblem({ ...empty, wholesalePrice: '9.90' })).toBe(
      'WHOLESALE_INCOMPLETE',
    );
    expect(
      priceRuleProblem({
        ...empty,
        promoPrice: '7.50',
        promoStartsOn: '2026-12-20',
      }),
    ).toBe('PROMO_INCOMPLETE');
    expect(
      priceRuleProblem({
        ...empty,
        promoPrice: '7.50',
        promoStartsOn: '2026-12-21',
        promoEndsOn: '2026-12-20',
      }),
    ).toBe('PROMO_DATES');
  });

  it('knows an empty rule', () => {
    expect(isEmptyRule(empty)).toBe(true);
    expect(isEmptyRule({ ...empty, promoPrice: '1' })).toBe(false);
  });
});
