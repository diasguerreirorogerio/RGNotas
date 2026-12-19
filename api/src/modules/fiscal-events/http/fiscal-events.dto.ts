import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  FISCAL_EVENT_DIRECTIONS,
  FISCAL_EVENT_MODELS,
  FISCAL_EVENT_STATUSES,
  type FiscalEventDirection,
  type FiscalEventModel,
  type FiscalEventStatus,
} from '../domain/fiscal-event';

export class ListFiscalEventsQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @IsOptional()
  @IsIn(FISCAL_EVENT_DIRECTIONS)
  direction?: FiscalEventDirection;

  @IsOptional()
  @IsIn(FISCAL_EVENT_MODELS)
  model?: FiscalEventModel;

  @IsOptional()
  @IsIn(FISCAL_EVENT_STATUSES)
  status?: FiscalEventStatus;

  /** Comma separated: 110111,110110 or a portal event name. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : value,
  )
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Matches(/^[A-Za-z0-9_]{1,80}$/, { each: true })
  types?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  actionable?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class SetFiscalEventsDigestDto {
  @IsBoolean()
  digest!: boolean;
}
