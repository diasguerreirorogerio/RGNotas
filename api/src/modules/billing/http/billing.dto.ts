import {
  IsIn,
  Matches,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { PLAN_SLUG_PATTERN } from '@/modules/plans/domain/plan-catalog';

export class PayerDto {
  @IsString() @MaxLength(120) name!: string;
  @IsString() @MaxLength(20) taxID!: string;
  @IsOptional() @IsString() @MaxLength(200) email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
}

/** Plan or avulso notes, paid with Pix (Woovi) or card (Stripe). */
export class CheckoutDto {
  @ApiPropertyOptional({ enum: ['plan', 'avulso'], default: 'plan' })
  @IsOptional()
  @IsIn(['plan', 'avulso'])
  kind?: 'plan' | 'avulso';

  /** A plan of the catalog (Admin → Planos); whether it is on sale is checked by the service. */
  @ApiPropertyOptional({ example: 'solo' })
  @IsOptional()
  @Matches(PLAN_SLUG_PATTERN)
  plan_slug?: string;

  @ApiPropertyOptional({ enum: ['monthly', 'annual'], default: 'monthly' })
  @IsOptional()
  @IsIn(['monthly', 'annual'])
  cycle?: 'monthly' | 'annual';

  @ApiPropertyOptional({ description: 'Notes to buy (avulso), minimum 3' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  units?: number;

  @ApiPropertyOptional({
    enum: ['pix', 'card', 'pix_key'],
    default: 'card',
    description:
      '`pix_key`: static Pix QR to the account key, confirmed by the platform within a business day',
  })
  @IsOptional()
  @IsIn(['pix', 'card', 'pix_key'])
  method?: 'pix' | 'card' | 'pix_key';

  @ApiPropertyOptional({
    description:
      'Payer data: required for monthly Pix (name, taxID, email, phone) and for a Pix avulso purchase (name and taxID, the CPF or CNPJ that receives the invoice)',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PayerDto)
  customer?: PayerDto;

  @ApiPropertyOptional({
    example: 'BEMVINDO10',
    description:
      'Discount coupon on the first payment of a plan (annual plan, or Pix to the account key)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  coupon_code?: string;
}

/** Checkout screen: what a coupon takes off before paying. */
export class CouponPreviewParams {
  @IsString() @MaxLength(30) code!: string;
}
export class CouponPreviewQuery {
  @Matches(PLAN_SLUG_PATTERN) plan_slug!: string;
  @IsIn(['monthly', 'annual']) cycle!: 'monthly' | 'annual';
  @IsOptional()
  @IsIn(['pix', 'card', 'pix_key'])
  method?: 'pix' | 'card' | 'pix_key';
}
export class ChangePlanDto {
  @ApiProperty({ example: 'equipe' })
  @Matches(PLAN_SLUG_PATTERN)
  plan_slug!: string;
}
export class PaymentStatusParams {
  @IsUUID() paymentId!: string;
}
export class CheckoutSessionParams {
  @IsString() @MaxLength(255) sessionId!: string;
}
