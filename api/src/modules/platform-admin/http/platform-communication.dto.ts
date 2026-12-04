import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { BROADCAST_SEGMENTS } from '../infra/read/platform-broadcast-recipients.read-repository';
import type { BroadcastSegment } from '../infra/read/platform-broadcast-recipients.read-repository';

const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class PlatformBannerDto {
  /** Empty or null removes the banner. */
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  message!: string | null;

  @IsIn(['info', 'warning'])
  level!: 'info' | 'warning';

  /** The banner disappears at this instant; null keeps it until removed. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  until!: Date | null;
}

export class PlatformMaintenanceDto {
  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  message!: string | null;
}

export class PlatformCommunicationDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => PlatformBannerDto)
  banner?: PlatformBannerDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => PlatformMaintenanceDto)
  maintenance?: PlatformMaintenanceDto;
}

export class PlatformBroadcastPreviewDto {
  @IsIn(BROADCAST_SEGMENTS)
  segment!: BroadcastSegment;
}

export class PlatformBroadcastDto extends PlatformBroadcastPreviewDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  subject!: string;

  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(10_000)
  body!: string;

  /** The count shown by the preview: the send is refused when the group changed. */
  @IsInt()
  @Min(1)
  expectedRecipients!: number;
}
