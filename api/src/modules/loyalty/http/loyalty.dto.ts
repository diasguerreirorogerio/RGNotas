import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class LoyaltyProgramDto {
  @IsBoolean()
  active!: boolean;

  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(50)
  cashbackPercent!: number;
}

export class LoyaltyEarnDto {
  @IsUUID()
  nfeDocumentId!: string;
}

export class LoyaltyRedeemDto {
  @IsUUID()
  nfeDocumentId!: string;

  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amountCents!: number;
}

export class LoyaltyAdjustDto {
  @IsInt()
  @Min(-1_000_000)
  @Max(1_000_000)
  amountCents!: number;

  @IsString()
  @MaxLength(200)
  description!: string;
}
