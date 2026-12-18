import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

/** Reais with up to two decimals, below R$ 10 million: "100", "100.5", "100.50". */
export const CASH_AMOUNT = /^(0|[1-9]\d{0,6})(\.\d{1,2})?$/;

export class OpenCashSessionDto {
  @IsString()
  @Matches(CASH_AMOUNT, {
    message: 'openingFloat must be an amount like 100.00',
  })
  openingFloat!: string;
}

export class CashMovementDto {
  @IsIn(['withdrawal', 'supply'])
  kind!: 'withdrawal' | 'supply';

  @IsString()
  @Matches(CASH_AMOUNT, { message: 'amount must be an amount like 50.00' })
  amount!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

export class AttachCashNoteDto {
  @IsUUID()
  nfeDocumentId!: string;
}

export class CloseCashSessionDto {
  @IsString()
  @Matches(CASH_AMOUNT, {
    message: 'countedCash must be an amount like 150.00',
  })
  countedCash!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
