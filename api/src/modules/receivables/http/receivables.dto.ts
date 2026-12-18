import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsISO8601,
  IsUUID,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MAX_DUE_DAYS } from '../application/pix-charge.service';
import { RECEIVABLE_FILTERS } from '../application/receivables.service';
import type { ReceivableFilter } from '../domain/receivable';

export class ConnectPixAccountDto {
  @ApiProperty({ description: 'App ID of the Woovi account (API/Plugins).' })
  @IsString()
  @Length(20, 400)
  appId!: string;
}

/** Settings → Recebimento por Pix → Efí: the application's credentials and the receiving key. */
export class ConnectEfiPixAccountDto {
  @IsString()
  @Length(1, 200)
  clientId!: string;

  @IsString()
  @Length(1, 200)
  clientSecret!: string;

  /** The .p12 of the Efí application, in base64. */
  @IsString()
  @Matches(/^(data:[^,]*,)?[A-Za-z0-9+/=\s]+$/, {
    message: 'certificate must be the .p12 file in base64',
  })
  @MaxLength(40000)
  certificate!: string;

  /** CPF, CNPJ, e-mail, phone (+55...) or random key registered in the same Efí account. */
  @IsString()
  @Length(1, 77)
  pixKey!: string;
}

export class CreatePixChargeDto {
  @ApiPropertyOptional({
    minimum: 1,
    maximum: MAX_DUE_DAYS,
    default: 3,
    description:
      'Days until the charge is due; the Pix expires at the end of that day (São Paulo).',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_DUE_DAYS)
  dueDays?: number;

  @ApiPropertyOptional({
    minimum: 1,
    description:
      'Amount in cents, up to the note total. Default: the note total.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  amountCents?: number;

  @ApiPropertyOptional({
    description: 'E-mail the charge to the customer on the note.',
  })
  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;

  @ApiPropertyOptional({
    description: 'E-mail the charge to this address instead.',
  })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({
    description:
      'E-mail the customer a day before, on the due day and 3 days after (needs a customer e-mail).',
  })
  @IsOptional()
  @IsBoolean()
  remind?: boolean;

  @ApiPropertyOptional({
    description:
      'A boleto with Pix at Efí instead of a Pix alone (Efí account only; R$ 5,00 or more; the note needs the customer name and CPF or CNPJ). The answer has `billet` with the linha digitável and the boleto links.',
  })
  @IsOptional()
  @IsBoolean()
  boleto?: boolean;
}

/** "Registrar a receber": the same as a Pix charge, without the Pix. */
export class CreateReceivableDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_DUE_DAYS)
  dueDays?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  amountCents?: number;

  @IsOptional()
  @IsBoolean()
  remind?: boolean;
}

export class ListReceivablesQueryDto {
  @IsOptional()
  @IsIn(RECEIVABLE_FILTERS)
  filter?: ReceivableFilter;

  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export class MarkReceivablePaidDto {
  /** YYYY-MM-DD or an ISO date-time; now when absent. */
  @IsOptional()
  @IsISO8601()
  paidAt?: string;
}

export class SetReceivableRemindDto {
  @IsBoolean()
  remind!: boolean;
}
