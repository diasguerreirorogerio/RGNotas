import { Transform } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PAID_PLAN_SLUGS } from '@/modules/plans/application/pricing.service';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class PlatformPlanGrantDto {
  @IsIn(PAID_PLAN_SLUGS as readonly string[])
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
