import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PLAN_SLUG_PATTERN } from '@/modules/plans/domain/plan-catalog';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Admin → Cupons: every field optional; omitted ones stay as they are. */
export class PlatformCouponUpdateDto {
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trimmed)
  @IsString()
  @MaxLength(200)
  description?: string | null;

  /** Empty: every plan. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(PLAN_SLUG_PATTERN, { each: true })
  planSlugs?: string[];

  @IsOptional()
  @IsIn(['any', 'monthly', 'annual'])
  cycles?: 'any' | 'monthly' | 'annual';

  /** Null: no limit. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxRedemptions?: number | null;

  /** Null: never expires. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsISO8601()
  expiresAt?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class PlatformCouponCreateDto extends PlatformCouponUpdateDto {
  @Transform(trimmed)
  @IsString()
  @MaxLength(30)
  code!: string;

  /** One of the two: percentOff (1 to 90) or amountOffCents. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(90)
  percentOff?: number | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  amountOffCents?: number | null;
}
