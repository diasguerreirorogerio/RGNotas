import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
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
