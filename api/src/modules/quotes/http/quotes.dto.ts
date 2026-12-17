import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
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
import { isValidCnpj, normalizeCnpj } from '@/shared/fiscal/cnpj';
import { isValidCpf, normalizeCpf } from '@/shared/fiscal/cpf';
import { QUOTE_STATUSES, type QuoteStatus } from '../domain/quote';

/** Up to R$ 10 million, like an invoice. */
export const MAX_QUOTE_CENTS = 1_000_000_000;

export class QuoteCustomerDto {
  @IsString()
  @Length(1, 300)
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
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  state?: string;
}

export class QuoteServiceDto {
  @IsString()
  @Length(1, 2000)
  description!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/)
  municipalityCode?: string;
}

export class SaveQuoteDto {
  @IsUUID()
  companyId!: string;

  @ValidateNested()
  @Type(() => QuoteCustomerDto)
  customer!: QuoteCustomerDto;

  @ValidateNested()
  @Type(() => QuoteServiceDto)
  service!: QuoteServiceDto;

  @IsInt()
  @Min(1)
  @Max(MAX_QUOTE_CENTS)
  amountCents!: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** YYYY-MM-DD. */
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  validUntil?: string;
}

export class ListQuotesQueryDto {
  @IsOptional()
  @IsIn(QUOTE_STATUSES)
  status?: QuoteStatus;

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

export class SetQuoteStatusDto {
  @IsIn(['open', 'accepted', 'declined'])
  status!: 'open' | 'accepted' | 'declined';
}

export class LinkQuoteInvoiceDto {
  @IsUUID()
  invoiceId!: string;
}

/** A valid CPF or CNPJ without punctuation, null when none was given, undefined when invalid. */
export function cleanQuoteTaxId(value?: string): string | null | undefined {
  if (!value?.trim()) return null;
  const cpf = normalizeCpf(value);
  if (cpf.length === 11 && isValidCpf(cpf)) return cpf;
  const cnpj = normalizeCnpj(value);
  if (isValidCnpj(cnpj)) return cnpj;
  return undefined;
}
