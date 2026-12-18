import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MANIFESTATIONS,
  NOT_DONE_REASON_MAX,
  type PurchaseNoteManifestation,
} from '../domain/purchase-note';
import { MAX_MARKUP_PERCENT } from '@/modules/service-favorites/domain/purchase-xml';

export const MAX_PAGE_SIZE = 100;

export class ListPurchaseNotesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number;
}

export class SetAutoSyncDto {
  @IsBoolean()
  autoSync!: boolean;
}

/** "Importar para produtos": first with `dryRun` true (the preview), then false to save. */
export class ImportPurchaseNoteDto {
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MARKUP_PERCENT)
  markupPercent?: number;

  @IsOptional()
  @IsBoolean()
  addToStock?: boolean;

  @IsBoolean()
  dryRun!: boolean;
}

/** "Responder à SEFAZ": the conclusive answer; `reason` only for `not_done` (15 to 255 characters). */
export class ManifestPurchaseNoteDto {
  @IsIn(MANIFESTATIONS)
  kind!: PurchaseNoteManifestation;

  @IsOptional()
  @IsString()
  @MaxLength(NOT_DONE_REASON_MAX)
  reason?: string;
}
