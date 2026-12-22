import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PAYABLE_STATUSES, type PayableStatus } from '../domain/payable';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ListPayablesQueryDto {
  @IsOptional()
  @IsIn(PAYABLE_STATUSES)
  status?: PayableStatus;

  @IsOptional()
  @Matches(DATE)
  dueFrom?: string;

  @IsOptional()
  @Matches(DATE)
  dueTo?: string;
}

/** A bill typed by hand: a supplier, a due date and an amount. */
export class CreatePayableDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  supplierName!: string;

  @IsOptional()
  @Matches(/^(\d{11}|\d{14})$/)
  supplierTaxId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  installment?: string;

  @Matches(DATE)
  dueDate!: string;

  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0.01)
  amount!: number;
}
