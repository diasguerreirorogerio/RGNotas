import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBase64,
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
import { MAX_ORDER_ITEMS } from '@/modules/product-orders/domain/product-order';
import { ProductOrderCustomerDto } from '@/modules/product-orders/http/product-orders.dto';
import { VISIT_OUTCOMES, type VisitOutcome } from '../domain/field-sales';

/** A manager says through whose eyes; ignored for a member who only sells. */
export class SalespersonQueryDto {
  @IsOptional()
  @IsUUID()
  salespersonId?: string;
}

export class ListSalesOrdersQueryDto extends SalespersonQueryDto {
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

export class SalesOrderItemDto {
  @IsUUID()
  productId!: string;

  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0.0001)
  @Max(99_999_999)
  quantity!: number;

  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(99_999_999)
  unitPrice!: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(99_999_999)
  discount?: number;
}

export class SalesOrderDto {
  /** Made by the app; sending the same one again gives back the order it created. */
  @Matches(/^[A-Za-z0-9-]{6,40}$/)
  externalRef!: string;

  @ValidateNested()
  @Type(() => ProductOrderCustomerDto)
  customer!: ProductOrderCustomerDto;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ORDER_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => SalesOrderItemDto)
  items!: SalesOrderItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(60)
  paymentTerms?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  /** YYYY-MM-DD. */
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  deliveryDate?: string;

  /** When it was taken, with or without signal. */
  @IsOptional()
  @IsISO8601({ strict: true })
  takenAt?: string;
}

export class SalesCustomerAddressDto {
  @IsString() @Length(1, 60) street!: string;
  @IsString() @Length(1, 60) number!: string;
  @IsOptional() @IsString() @MaxLength(60) complement?: string;
  @IsString() @Length(1, 60) district!: string;
  @Matches(/^\d{8}$/) zip!: string;
  @Matches(/^\d{7}$/) cityCode!: string;
  @IsString() @Length(1, 60) city!: string;
  @Matches(/^[A-Z]{2}$/) state!: string;
}

export class SalesCustomerDto {
  @IsString()
  @MaxLength(20)
  taxId!: string;

  @IsString()
  @Length(1, 300)
  name!: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @Matches(/^\d{8,15}$/)
  phone?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => SalesCustomerAddressDto)
  address?: SalesCustomerAddressDto;
}

export class RouteDto {
  /** One bit per day: 1 Sunday ... 64 Saturday. */
  @IsInt()
  @Min(0)
  @Max(127)
  weekdays!: number;

  @IsInt()
  @Min(0)
  @Max(999)
  position!: number;
}

export class AssignCustomerDto extends RouteDto {
  /** Null frees the customer to every salesperson. */
  @IsOptional()
  @IsUUID()
  salespersonId?: string | null;
}

export class VisitDto {
  @IsUUID()
  id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  customerTaxId?: string;

  @IsString()
  @Length(1, 300)
  customerName!: string;

  @IsIn(VISIT_OUTCOMES)
  outcome!: VisitOutcome;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;

  @IsISO8601({ strict: true })
  visitedAt!: string;
}

export class TeamQueryDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month!: string;
}

export class PhotoDto {
  /** The image in base64, already reduced (60 KB at most). */
  @IsBase64()
  @MaxLength(81_000)
  content!: string;
}
