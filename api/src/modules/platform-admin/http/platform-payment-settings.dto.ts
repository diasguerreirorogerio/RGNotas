import { Transform } from 'class-transformer';
import {
  IsIn,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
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
  efiEnabled?: boolean;

  /** Homologação (true) or the real Efí API (false). */
  @IsOptional()
  @IsBoolean()
  efiSandbox?: boolean;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(200)
  efiClientId?: string;

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(200)
  efiClientSecret?: string;

  /** The .p12 Efí issued, in base64; checked by the service. */
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(/^$|^(data:[^,]*,)?[A-Za-z0-9+/=\s]+$/, {
    message: 'efiCertificate must be the .p12 file in base64',
  })
  @MaxLength(40000)
  efiCertificate?: string;

  /** CPF, CNPJ, e-mail, phone (+55...) or random key registered in the Efí account. */
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(77)
  efiPixKey?: string;

  /** Who charges the "Pix" checkout method. */
  @IsOptional()
  @IsIn(['woovi', 'efi'])
  pixProvider?: 'woovi' | 'efi';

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

  @IsOptional()
  @IsBoolean()
  renewalNoticesEnabled?: boolean;

  /** Days before the due date, comma separated ("7,1"); "0" = none; empty = default. */
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(/^$|^\d{1,2}(\s*,\s*\d{1,2}){0,4}$/, {
    message: 'renewalNoticeDays must be up to 5 numbers separated by commas',
  })
  renewalNoticeDays?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  paymentGraceDays?: number;

  /** Days after the grace before an unpaid account is suspended; 0 = never. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  nonpaymentSuspendDays?: number;

  /** Notes a new account gets once, free, at sign-up; 0 = none. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  welcomeFreeNotes?: number;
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

/** Admin → Cobrança → Modo da instalação. */
export class PlatformDeploymentModeDto {
  @IsIn(['cloud', 'self_hosted'])
  mode!: 'cloud' | 'self_hosted';
}
