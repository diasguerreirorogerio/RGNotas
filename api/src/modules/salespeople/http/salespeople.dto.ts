import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class SalespersonDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  commissionPercent!: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  /** The member this salesperson signs in as in the sales app; null removes the access. */
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  memberEmail?: string | null;

  /** Largest discount over the price of the day; null = no limit. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  maxDiscountPercent?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_999)
  monthlyGoalCents?: number | null;
}

export class LinkSaleDto {
  @IsUUID()
  nfeDocumentId!: string;
}

export class CommissionsQueryDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month!: string;
}
