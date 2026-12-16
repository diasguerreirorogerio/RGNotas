import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class PlatformAccountReasonDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class PlatformAccountNoteDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  body!: string;
}

export class PlatformImpersonationDto extends PlatformAccountReasonDto {
  @IsUUID()
  tenantId!: string;
}

export class PlatformAccountDeletionDto extends PlatformAccountReasonDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(3)
  @MaxLength(320)
  confirmEmail!: string;
}

/** Admin → Contas: turn NF-e and NFC-e production on or off for the account. */
export class PlatformNfeLiveDto extends PlatformAccountReasonDto {
  @IsBoolean()
  enabled!: boolean;
}
