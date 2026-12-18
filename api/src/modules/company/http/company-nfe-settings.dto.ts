import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  NFE_ICMS_CST_VALUES,
  NFE_PIS_COFINS_CST_VALUES,
  type NfeIcmsCst,
} from '../domain/nfe-settings';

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
    enum: [1, 3, 4],
    description:
      'Tax regime code (CRT). Leave it out: it follows the tax regime of the company (Simples Nacional is 1, MEI is 4, Lucro Presumido and Lucro Real are 3, the regime normal). Only send it to override.',
  })
  @IsOptional()
  @IsIn([1, 3, 4])
  crt?: 1 | 3 | 4;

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
    enum: [...NFE_PIS_COFINS_CST_VALUES],
    description:
      'Default PIS CST. Left out: 49 (zeroed group) in the Simples Nacional, 01 (by rate, `pPIS`) in the regime normal (CRT 3).',
  })
  @IsOptional()
  @IsIn([...NFE_PIS_COFINS_CST_VALUES])
  defaultPisCst?: string;

  @ApiPropertyOptional({
    enum: [...NFE_PIS_COFINS_CST_VALUES],
    description:
      'Default COFINS CST. Left out: 49 (zeroed group) in the Simples Nacional, 01 (by rate, `pCOFINS`) in the regime normal (CRT 3).',
  })
  @IsOptional()
  @IsIn([...NFE_PIS_COFINS_CST_VALUES])
  defaultCofinsCst?: string;

  @ApiPropertyOptional({
    enum: [...NFE_ICMS_CST_VALUES],
    default: '00',
    description:
      'Regime normal (CRT 3) only: CST of the ICMS of the items that do not send one (00 taxed, 20 reduced base, 40 exempt, 41 not taxed, 50 suspended, 51 deferred, 60 charged before by ST, 90 others). Left out, the saved value stays.',
  })
  @IsOptional()
  @IsIn([...NFE_ICMS_CST_VALUES])
  defaultIcmsCst?: NfeIcmsCst;

  @ApiPropertyOptional({
    nullable: true,
    minimum: 0,
    maximum: 100,
    example: 18,
    description:
      'Regime normal (CRT 3) only: ICMS rate in percent (up to 4 decimals) of the items that do not send `pICMS`. Left out, the saved value stays; `null` clears it.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pICMS?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    minimum: 0,
    maximum: 100,
    example: 0.65,
    description:
      'Regime normal (CRT 3) only: PIS rate in percent (up to 4 decimals), as the accountant informs (0.65 in the cumulative regime, 1.65 in the non-cumulative). Left out, the saved value stays; `null` clears it.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pPIS?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    minimum: 0,
    maximum: 100,
    example: 3,
    description:
      'Regime normal (CRT 3) only: COFINS rate in percent (up to 4 decimals), as the accountant informs (3 in the cumulative regime, 7.6 in the non-cumulative). Left out, the saved value stays; `null` clears it.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pCOFINS?: number | null;
}
