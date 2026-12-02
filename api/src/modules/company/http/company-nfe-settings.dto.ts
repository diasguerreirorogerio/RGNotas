import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateCompanyNfeSettingsDto {
  @ApiPropertyOptional({
    example: '110042490114',
    description:
      'State registration (IE) of the company, digits (dots and dashes are accepted). Validated for the state of the company; `ISENTO` is not valid for an issuer. Leave it out to use the IE the SEFAZ has for the CNPJ (when there is exactly one enabled; else 422 `STATE_REGISTRATION_REQUIRED`).',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(18)
  stateRegistration?: string;

  @ApiPropertyOptional({
    enum: [1, 4],
    description:
      'Tax regime code (CRT). Leave it out: it follows the tax regime of the company (Simples Nacional is 1, MEI is 4). Only send it to override.',
  })
  @IsOptional()
  @IsIn([1, 4])
  crt?: 1 | 4;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 999,
    default: 1,
    description: 'Series used by default on new NF-e.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  defaultSeries?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 999,
    default: 1,
    description:
      'Series used by default on new NFC-e (apart from the NF-e one).',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  nfceDefaultSeries?: number;

  @ApiPropertyOptional({
    default: false,
    deprecated: true,
    description:
      'Deprecated and ignored. The NFC-e is always issued off-line (contingency, tpEmis 9) by itself when the SEFAZ cannot be reached. Still accepted so older integrations keep working.',
  })
  @IsOptional()
  @IsBoolean()
  nfceAutoOffline?: boolean;

  @ApiPropertyOptional({
    default: 'Venda de mercadoria',
    maxLength: 60,
    description:
      'Nature of the operation used when the NF-e does not send one.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  defaultNatOp?: string;

  @ApiPropertyOptional({
    enum: ['102', '101', '400', '500'],
    default: '102',
    description:
      'Default CSOSN of the items (Simples Nacional): 102 and 400 without credit, 101 with credit (needs `pCredSN`), 500 ICMS charged before by substitution.',
  })
  @IsOptional()
  @IsIn(['102', '101', '400', '500'])
  defaultCsosn?: '102' | '101' | '400' | '500';

  @ApiPropertyOptional({
    nullable: true,
    minimum: 0,
    maximum: 100,
    example: 1.25,
    description:
      'Rate of the credit allowed by the Simples Nacional (`pCredSN`), in percent, up to 4 decimals. Required to issue with CSOSN 101 (the value of the credit, `vCredICMSSN`, is the value of the item times this rate). Left out, the saved value stays; `null` clears it.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pCredSN?: number | null;

  @ApiPropertyOptional({
    default: false,
    description:
      'Put the IBS/CBS of the Simples Nacional in the NF-e and NFC-e XML (NT 2026.005): `cAtivSN` on each item, the `IBSCBS` group with CST 000, cClassTrib 000001 and `gTribSN`, and the `IBSCBSTot` totals. Only for CRT 1 (the MEI never informs it) and, for now, only in homologação. Turning it on needs `pIBSSN` and `pCBSSN` (else 422 `NFE_IBS_CBS_SIMPLES_INCOMPLETE`). Left out, the saved value stays.',
  })
  @IsOptional()
  @IsBoolean()
  ibsCbsSimples?: boolean;

  @ApiPropertyOptional({
    enum: ['01', '02', '03', '04', '90'],
    default: '01',
    description:
      'Simples Nacional activity code of the items (`cAtivSN`): 01 resale or sale of goods made by the company (Anexo I), 02 other goods without ICMS (Anexo I), 03 and 04 the same with incentive in the Zona Franca de Manaus (Anexo II), 90 not taxable. Left out, the saved value stays.',
  })
  @IsOptional()
  @IsIn(['01', '02', '03', '04', '90'])
  cAtivSN?: '01' | '02' | '03' | '04' | '90';

  @ApiPropertyOptional({
    nullable: true,
    minimum: 0,
    maximum: 100,
    example: 0.1,
    description:
      'Effective IBS rate of the Simples Nacional (`pIBSSN`), in percent, up to 4 decimals, as the accountant informs. `vIBSSN` is the value of the item (goods less discount plus freight, insurance and other costs) times this rate. Left out, the saved value stays; `null` clears it.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pIBSSN?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    minimum: 0,
    maximum: 100,
    example: 0.9,
    description:
      'Effective CBS rate of the Simples Nacional (`pCBSSN`), in percent, up to 4 decimals, as the accountant informs. Left out, the saved value stays; `null` clears it.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pCBSSN?: number | null;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 8,
    default: 0,
    description: 'Default origin of the goods.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(8)
  defaultOrigin?: number;

  @ApiPropertyOptional({
    enum: ['49'],
    default: '49',
    description: 'Default PIS CST (zeroed group, Simples Nacional).',
  })
  @IsOptional()
  @Matches(/^49$/)
  defaultPisCst?: string;

  @ApiPropertyOptional({
    enum: ['49'],
    default: '49',
    description: 'Default COFINS CST (zeroed group, Simples Nacional).',
  })
  @IsOptional()
  @Matches(/^49$/)
  defaultCofinsCst?: string;
}
