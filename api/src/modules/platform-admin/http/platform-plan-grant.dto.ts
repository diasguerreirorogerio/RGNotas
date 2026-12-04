import { Transform } from 'class-transformer';
import {
  Matches,
  IsInt,
  Max,
  Min,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PLAN_SLUG_PATTERN } from '@/modules/plans/domain/plan-catalog';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class PlatformPlanGrantDto {
  @Matches(PLAN_SLUG_PATTERN)
  planSlug!: string;

  @Transform(trimmed)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;

  /** End of the grant (ISO 8601). Omitted or null: until revoked. */
  @IsOptional()
  @IsISO8601({ strict: true })
  until?: string | null;
}

export class PlatformPlanRevokeDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class PlatformPlanExtendDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;

  /** Days added to the end of the grant (from today when it already ended). */
  @IsInt()
  @Min(1)
  @Max(366)
  days!: number;
}
