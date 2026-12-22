import { IsInt, IsOptional, Max, Min, ValidateIf } from 'class-validator';
import { MAX_CREDIT_LIMIT_CENTS } from '../domain/store-credit';

export class SetStoreCreditTermsDto {
  /** Most the customer may owe; null turns fiado off for the customer. */
  @ValidateIf((o: SetStoreCreditTermsDto) => o.limitCents !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_CREDIT_LIMIT_CENTS)
  limitCents!: number | null;

  /** Days to pay each sale; null or left out = 30. */
  @IsOptional()
  @ValidateIf((o: SetStoreCreditTermsDto) => o.days !== null)
  @IsInt()
  @Min(1)
  @Max(365)
  days?: number | null;
}
