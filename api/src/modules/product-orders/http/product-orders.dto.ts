import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MAX_ORDER_ITEMS,
  PRODUCT_ORDER_STATUSES,
  type ProductOrderStatus,
} from '../domain/product-order';

export class ProductOrderCustomerDto {
  @IsString()
  @Length(1, 60)
  name!: string;

  /** CPF or CNPJ, with or without punctuation. */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  taxId?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  street?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  number?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  district?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{5}-?\d{3}$/)
  zip?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/)
  cityCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  city?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  state?: string;
}

export class ProductOrderItemDto {
  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  code?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(\d{8}|\d{12,14})$/)
  gtin?: string;

  @IsString()
  @Length(1, 120)
  description!: string;

  @IsString()
  @Matches(/^\d{8}$/)
  ncm!: string;

  @IsString()
  @Matches(/^\d{4}$/)
  cfop!: string;

  @IsString()
  @Length(1, 6)
  unit!: string;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(99_999_999)
  quantity!: number;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(99_999_999)
  unitPrice!: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99_999_999)
  discount?: number;
}

export class SaveProductOrderDto {
  @IsUUID()
  companyId!: string;

  @ValidateNested()
  @Type(() => ProductOrderCustomerDto)
  customer!: ProductOrderCustomerDto;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ORDER_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ProductOrderItemDto)
  items!: ProductOrderItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** YYYY-MM-DD. */
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  deliveryDate?: string;
}

export class ListProductOrdersQueryDto {
  @IsOptional()
  @IsIn(PRODUCT_ORDER_STATUSES)
  status?: ProductOrderStatus;

  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export class SetProductOrderStatusDto {
  @IsIn(['open', 'accepted', 'declined'])
  status!: 'open' | 'accepted' | 'declined';
}

export class LinkProductOrderNoteDto {
  @IsUUID()
  documentId!: string;
}
