import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Every field is optional: only what is sent changes. An empty string removes a stored value. */
export class PlatformPaymentSettingsDto {
  @IsOptional()
  @IsBoolean()
  stripeEnabled?: boolean;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(/^$|^(sk|rk)_(live|test)_[A-Za-z0-9]+$/, {
    message: 'stripeSecretKey must start with sk_live_ or sk_test_',
  })
  @MaxLength(255)
  stripeSecretKey?: string;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(/^$|^whsec_[A-Za-z0-9]+$/, {
    message: 'stripeWebhookSecret must start with whsec_',
  })
  @MaxLength(255)
  stripeWebhookSecret?: string;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(/^$|^bpc_[A-Za-z0-9]+$/, {
    message: 'stripePortalConfigurationId must start with bpc_',
  })
  @MaxLength(120)
  stripePortalConfigurationId?: string;

  @IsOptional()
  @IsBoolean()
  wooviEnabled?: boolean;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(500)
  wooviAppId?: string;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(/^$|^.{16,200}$/, {
    message: 'wooviWebhookToken must have 16 to 200 characters',
  })
  wooviWebhookToken?: string;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(60)
  checkoutDisplayName?: string;

  @IsOptional()
  @IsBoolean()
  pixKeyEnabled?: boolean;

  /** CPF, CNPJ, e-mail, phone (+55...) or random key (EVP). Validated by the service. */
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(77)
  pixKey?: string;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(25)
  pixKeyName?: string;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(15)
  pixKeyCity?: string;
}

export class PixKeyPaymentParams {
  @IsUUID() id!: string;
}

export class PixKeyConfirmDto {
  /** The statement entry that shows the money (OFX FITID or CSV id), when confirmed by import. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  statementRef?: string;
}

export class PixKeyStatementDto {
  /** The OFX or CSV file exported by the bank, as text. */
  @IsString()
  @MaxLength(900_000)
  content!: string;
}
