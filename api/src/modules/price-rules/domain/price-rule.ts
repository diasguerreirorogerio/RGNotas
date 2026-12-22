/** Atacado (a lower price from a quantity on) and a promotional price between two days, of one product. */
export interface PriceRule {
  productId: string;
  /** Decimal text, up to 4 places; null with no atacado. */
  wholesalePrice: string | null;
  wholesaleMinQuantity: string | null;
  promoPrice: string | null;
  /** `YYYY-MM-DD`, both inclusive. */
  promoStartsOn: string | null;
  promoEndsOn: string | null;
}

export type PriceRuleInput = Omit<PriceRule, 'productId'>;

export interface PriceRuleScope {
  tenantId: string;
  companyId: string;
}

export type PriceRuleProblem =
  'WHOLESALE_INCOMPLETE' | 'PROMO_INCOMPLETE' | 'PROMO_DATES';

/** What is wrong with the rule, or null. Each part is all set or all empty. */
export function priceRuleProblem(
  input: PriceRuleInput,
): PriceRuleProblem | null {
  if ((input.wholesalePrice === null) !== (input.wholesaleMinQuantity === null))
    return 'WHOLESALE_INCOMPLETE';
  const promo = [input.promoPrice, input.promoStartsOn, input.promoEndsOn];
  if (promo.some((v) => v === null) && promo.some((v) => v !== null))
    return 'PROMO_INCOMPLETE';
  if (
    input.promoStartsOn !== null &&
    input.promoEndsOn !== null &&
    input.promoEndsOn < input.promoStartsOn
  )
    return 'PROMO_DATES';
  return null;
}

/** True when nothing is set: the rule is removed. */
export const isEmptyRule = (input: PriceRuleInput): boolean =>
  Object.values(input).every((value) => value === null);

export abstract class PriceRulesRepository {
  abstract list(scope: PriceRuleScope): Promise<PriceRule[]>;
  /** Saves the rule of a product of the company; null when it is not one of its products. */
  abstract save(
    scope: PriceRuleScope,
    productId: string,
    input: PriceRuleInput,
  ): Promise<PriceRule | null>;
  /** False when the product is not one of the company's. */
  abstract remove(scope: PriceRuleScope, productId: string): Promise<boolean>;
}
