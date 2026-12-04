import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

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
