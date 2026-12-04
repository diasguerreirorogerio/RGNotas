import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PLAN_SLUG_PATTERN } from '@/modules/plans/domain/plan-catalog';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Admin → Planos: every field optional; omitted ones stay as they are. */
export class PlatformPlanUpdateDto {
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  name?: string;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(500)
  description?: string;

  /** Full monthly price, in cents. */
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(10_000_000)
  monthlyPriceCents?: number;

  /** Price per month in the annual cycle, in cents. */
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(10_000_000)
  annualMonthlyCents?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  allowance?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999999)
  maxActiveCompanies?: number;

  /** Null: no daily limit. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  dailyLimit?: number | null;

  @IsOptional()
  @IsIn(['community', 'email', 'priority'])
  supportTier?: 'community' | 'email' | 'priority';

  /** Off: taken off sale; current subscribers keep the plan. */
  @IsOptional()
  @IsBoolean()
  sellable?: boolean;

  /** `unlisted`: sold only through a direct link. */
  @IsOptional()
  @IsIn(['public', 'unlisted'])
  visibility?: 'public' | 'unlisted';

  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  sortOrder?: number;
}

export class PlatformPlanCreateDto extends PlatformPlanUpdateDto {
  @Matches(PLAN_SLUG_PATTERN)
  slug!: string;

  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  declare name: string;

  @IsInt()
  @Min(100)
  @Max(10_000_000)
  declare monthlyPriceCents: number;

  @IsInt()
  @Min(100)
  @Max(10_000_000)
  declare annualMonthlyCents: number;

  @IsInt()
  @Min(0)
  @Max(1_000_000)
  declare allowance: number;
}
