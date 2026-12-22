import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  PriceRulesRepository,
  isEmptyRule,
  priceRuleProblem,
  type PriceRule,
  type PriceRuleInput,
  type PriceRuleScope,
} from '../domain/price-rule';

const MESSAGES = {
  WHOLESALE_INCOMPLETE: 'Informe o preço de atacado e a quantidade mínima',
  PROMO_INCOMPLETE: 'Informe o preço da promoção, o início e o fim',
  PROMO_DATES: 'A promoção não pode acabar antes de começar',
} as const;

function notFound(): NotFoundException {
  return new NotFoundException({
    code: 'PRICE_RULE_PRODUCT_NOT_FOUND',
    message: 'Produto não encontrado',
  });
}

/** Preço de atacado e promoção of the company's products. */
@Injectable()
export class PriceRulesService {
  constructor(private readonly rules: PriceRulesRepository) {}

  list(scope: PriceRuleScope): Promise<PriceRule[]> {
    return this.rules.list(scope);
  }

  /** Saves the rule; with nothing set the rule is removed (and null comes back). */
  async save(
    scope: PriceRuleScope,
    productId: string,
    input: PriceRuleInput,
  ): Promise<PriceRule | null> {
    const problem = priceRuleProblem(input);
    if (problem)
      throw new UnprocessableEntityException({
        code: `PRICE_RULE_${problem}`,
        message: MESSAGES[problem],
      });
    if (isEmptyRule(input)) {
      if (!(await this.rules.remove(scope, productId))) throw notFound();
      return null;
    }
    const saved = await this.rules.save(scope, productId, input);
    if (!saved) throw notFound();
    return saved;
  }
}
