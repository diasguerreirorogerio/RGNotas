import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MAX_DUE_DAYS } from '../application/pix-charge.service';

export class ConnectPixAccountDto {
  @ApiProperty({ description: 'App ID of the Woovi account (API/Plugins).' })
  @IsString()
  @Length(20, 400)
  appId!: string;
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
}
