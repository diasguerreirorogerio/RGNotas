import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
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

/** "Baixar ZIP": the marked notes (`ids`, comma separated) or a period (`from` and `to`, YYYY-MM-DD). */
export class ZipPurchaseNotesQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(3800)
  ids?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

/** "Pedir XML completo" of the marked notes: they go into the queue of the worker. */
export class QueueXmlDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  ids!: string[];
}

export class SetAutoRequestXmlDto {
  @IsBoolean()
  autoRequestXml!: boolean;
}

export class RecoverNsuDto {
  @IsString()
  @Matches(/^\d{1,15}$/)
  nsu!: string;
}
