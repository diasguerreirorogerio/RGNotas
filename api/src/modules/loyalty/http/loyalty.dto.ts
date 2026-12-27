import { IsBoolean, IsInt, IsNumber, IsUUID, Max, Min } from 'class-validator';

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
