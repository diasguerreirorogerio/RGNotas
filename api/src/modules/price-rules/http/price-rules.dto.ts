import { IsNumber, Matches, Max, Min, ValidateIf } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const money = { maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false };

/** Every field null removes the rule. Atacado needs both its fields; the promotion needs all three. */
export class PriceRuleDto {
  @ValidateIf((o: PriceRuleDto) => o.wholesalePrice !== null)
  @IsNumber(money)
  @Min(0)
  @Max(99999999999)
  wholesalePrice!: number | null;

  @ValidateIf((o: PriceRuleDto) => o.wholesaleMinQuantity !== null)
  @IsNumber(money)
  @Min(0.0001)
  @Max(99999999999)
  wholesaleMinQuantity!: number | null;

  @ValidateIf((o: PriceRuleDto) => o.promoPrice !== null)
  @IsNumber(money)
  @Min(0)
  @Max(99999999999)
  promoPrice!: number | null;

  @ValidateIf((o: PriceRuleDto) => o.promoStartsOn !== null)
  @Matches(DATE)
  promoStartsOn!: string | null;

  @ValidateIf((o: PriceRuleDto) => o.promoEndsOn !== null)
  @Matches(DATE)
  promoEndsOn!: string | null;
}
