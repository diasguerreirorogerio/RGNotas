import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_KIT_ITEMS, MAX_VARIANTS } from '../domain/product-structure';

export class CreateVariantsDto {
  @IsArray()
  @ArrayMaxSize(MAX_VARIANTS)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  sizes!: string[];

  @IsArray()
  @ArrayMaxSize(MAX_VARIANTS)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  colors!: string[];
}

export class KitItemDto {
  @IsUUID()
  productId!: string;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(99_999)
  quantity!: number;
}

export class SetKitDto {
  @IsArray()
  @ArrayMaxSize(MAX_KIT_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => KitItemDto)
  items!: KitItemDto[];
}
