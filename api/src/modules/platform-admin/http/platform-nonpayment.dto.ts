import { Transform } from 'class-transformer';
import {
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { NONPAYMENT_MAX_HOLD_DAYS } from '@/modules/billing/domain/nonpayment';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class PlatformNonpaymentResendDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class PlatformNonpaymentHoldDto extends PlatformNonpaymentResendDto {
  /** Days without notices or suspension, counted from today (or from the hold already given). */
  @IsInt()
  @Min(1)
  @Max(NONPAYMENT_MAX_HOLD_DAYS)
  days!: number;
}
