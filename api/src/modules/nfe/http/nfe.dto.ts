import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { NumericOption } from '@/shared/http/numeric-option';
import { NFE_ITEM_ICMS_CST_VALUES } from '@/modules/company/domain/nfe-settings';

const money = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };

export class NfeAddressDto {
  @ApiProperty({ maxLength: 60, example: 'Rua das Flores' })
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  street!: string;

  @ApiProperty({ maxLength: 60, example: '10' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  number!: string;

  @ApiPropertyOptional({ maxLength: 60, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  complement?: string | null;

  @ApiProperty({ maxLength: 60, example: 'Centro' })
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  district!: string;

  @ApiProperty({ example: '01001000', description: 'CEP, 8 digits.' })
  @IsString()
  @Matches(/^\d{5}-?\d{3}$/)
  zip!: string;

  @ApiProperty({ example: '3550308', description: 'IBGE code, 7 digits.' })
  @IsString()
  @Matches(/^\d{7}$/)
  cityCode!: string;

  @ApiProperty({ maxLength: 60, example: 'São Paulo' })
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  city!: string;

  @ApiProperty({ example: 'SP', minLength: 2, maxLength: 2 })
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  state!: string;
}

export class NfeRecipientDto {
  @ApiProperty({
    example: '123.456.789-09',
    description: 'CPF or CNPJ (the alphanumeric CNPJ is accepted).',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(18)
  taxId!: string;

  @ApiProperty({ maxLength: 60, example: 'Maria da Silva' })
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name!: string;

  @ApiProperty({
    enum: [1, 2, 9],
    description:
      '1 contributor (needs `stateRegistration`), 2 exempt, 9 non-contributor.',
  })
  @NumericOption('indIeDest', [1, 2, 9])
  indIeDest!: 1 | 2 | 9;

  @ApiPropertyOptional({ nullable: true, maxLength: 18 })
  @IsOptional()
  @IsString()
  @MaxLength(18)
  stateRegistration?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 60 })
  @IsOptional()
  @IsEmail()
  @MaxLength(60)
  email?: string | null;

  @ApiProperty({ type: NfeAddressDto })
  @IsObject()
  @ValidateNested()
  @Type(() => NfeAddressDto)
  address!: NfeAddressDto;
}

export class NfeItemTaxDto {
  @ApiPropertyOptional({ minimum: 0, maximum: 8 })
  @IsOptional()
  @NumericOption('origin', [0, 1, 2, 3, 4, 5, 6, 7, 8])
  origin?: number;

  @ApiPropertyOptional({
    enum: ['102', '101', '400', '500', '201', '202'],
    description:
      'Simples Nacional CSOSN. 101 gives the credit (needs the `pCredSN` of the company settings or of this item); 500 is ICMS charged before by substitution. 201 (with credit) and 202 (without) charge the ICMS-ST: send `pMVAST`, `pICMSST` and `pICMS` (NF-e only).',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{3}$/)
  csosn?: string;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'CSOSN 101: rate of the credit in percent (up to 4 decimals). Left out, the one of the company settings is used.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pCredSN?: number;

  @ApiPropertyOptional({
    description:
      'CSOSN 101: value of the credit (`vCredICMSSN`), up to 2 decimals. Left out, it is the value of the item times `pCredSN`.',
  })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  vCredICMSSN?: number;

  @ApiPropertyOptional({
    description:
      'CSOSN 500, informational: base of the ICMS-ST withheld before. Send it with `pST` and `vICMSSTRet`.',
  })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  vBCSTRet?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'CSOSN 500, informational: ICMS-ST rate in percent (up to 4 decimals).',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pST?: number;

  @ApiPropertyOptional({
    description: 'CSOSN 500, informational: ICMS of the substitute.',
  })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  vICMSSubstituto?: number;

  @ApiPropertyOptional({
    description: 'CSOSN 500, informational: ICMS-ST withheld before.',
  })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  vICMSSTRet?: number;

  @ApiPropertyOptional({
    example: '49',
    description:
      'PIS CST. Simples Nacional: 49 (zeroed `PISOutr`). Regime normal (CRT 3): 01 or 02 by rate (`pPIS`), 04 to 09 not taxed, the rest as other operations. Left out, the one of the company settings.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}$/)
  pisCst?: string;

  @ApiPropertyOptional({
    example: '49',
    description: 'COFINS CST, as `pisCst`.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}$/)
  cofinsCst?: string;

  @ApiPropertyOptional({
    enum: [...NFE_ITEM_ICMS_CST_VALUES],
    description:
      'Regime normal (CRT 3) only: CST of the ICMS (00 taxed, 20 reduced base, 40 exempt, 41 not taxed, 50 suspended, 51 deferred, 60 charged before by ST, 90 others). Left out, the one of the company settings. A Simples company sends `csosn` instead.',
  })
  @IsOptional()
  @IsIn([...NFE_ITEM_ICMS_CST_VALUES])
  cst?: string;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'ICMS rate in percent (up to 4 decimals). CRT 3: for CST 00, 10, 20 and 90; CSOSN 201/202: the rate of the operation itself, discounted from the ICMS-ST. Left out, the one of the company settings.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pICMS?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'CRT 3, CST 20 (and 90): reduction of the ICMS base in percent (up to 4 decimals).',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pRedBC?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'CRT 3: PIS rate in percent (up to 4 decimals). Left out, the one of the company settings.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pPIS?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'CRT 3: COFINS rate in percent (up to 4 decimals). Left out, the one of the company settings.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pCOFINS?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 1000,
    description:
      'ICMS-ST (CSOSN 201/202, CST 10; NF-e only): MVA in percent (up to 4 decimals), as the protocol or convênio gives it, already adjusted when the sale is interstate.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1000)
  pMVAST?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'ICMS-ST: internal ICMS rate of the destination, in percent. Required with `pMVAST`.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pICMSST?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'ICMS-ST: reduction of the ST base, in percent. Left out, no reduction.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pRedBCST?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'DIFAL (CRT 3, NF-e to another state for a final consumer who is not an ICMS contributor): internal ICMS rate of the destination for the product, in percent, without the FCP. Required in that sale for the items with ICMS (CST 00, 10, 20, 90); the interstate rate is `pICMS` (4, 7 or 12).',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pICMSUFDest?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description:
      'DIFAL: FCP (Fundo de Combate à Pobreza) rate of the destination, in percent. Left out, no FCP.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  pFCPUFDest?: number;

  @ApiPropertyOptional({
    enum: ['single', 'double'],
    description:
      'DIFAL: the base the destination uses, `single` (base única, the default) or `double` (base dupla, in the states that adopted it).',
  })
  @IsOptional()
  @IsIn(['single', 'double'])
  difalBase?: 'single' | 'double';
}

/** One lot of the product (`rastro`). */
export class NfeItemBatchDto {
  @ApiProperty({ minLength: 1, maxLength: 20, example: 'L2026-118' })
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  number!: string;

  @ApiProperty({
    example: 12,
    description: 'How much of the item came from this lot (up to 3 decimals).',
  })
  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @Min(0.001)
  quantity!: number;

  @ApiProperty({ example: '2026-11-02', description: 'Manufacture date.' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  manufacturedOn!: string;

  @ApiProperty({ example: '2027-05-02', description: 'Expiry date.' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  expiresOn!: string;

  @ApiPropertyOptional({
    maxLength: 20,
    description:
      'Aggregation code (`cAgreg`), such as the GTIN of the package.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  aggregationCode?: string;
}

export class NfeItemDto {
  @ApiProperty({ maxLength: 60, example: 'SKU1' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  code!: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'GTIN, or leave out for "SEM GTIN".',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(\d{8}|\d{12}|\d{13}|\d{14})$/)
  gtin?: string | null;

  @ApiProperty({ minLength: 1, maxLength: 120 })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  description!: string;

  @ApiProperty({ example: '61091000', description: 'NCM, 8 digits.' })
  @IsString()
  @MaxLength(20)
  ncm!: string;

  @ApiPropertyOptional({ nullable: true, example: '2806400' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{7}$/)
  cest?: string | null;

  @ApiProperty({ example: '5102', description: 'CFOP, 4 digits.' })
  @IsString()
  @MaxLength(20)
  cfop!: string;

  @ApiProperty({ maxLength: 6, example: 'UN' })
  @IsString()
  @MinLength(1)
  @MaxLength(6)
  unit!: string;

  @ApiProperty({ description: 'Up to 4 decimals.', example: 2 })
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0.0001)
  @Max(99999999999)
  quantity!: number;

  @ApiProperty({ description: 'Up to 10 decimals.', example: 10 })
  @IsNumber({ maxDecimalPlaces: 10, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(99999999999)
  unitPrice!: number;

  @ApiPropertyOptional({ description: 'Up to 2 decimals.' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  discount?: number;

  @ApiPropertyOptional({ description: 'Up to 2 decimals.' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  freight?: number;

  @ApiPropertyOptional({ description: 'Up to 2 decimals.' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  insurance?: number;

  @ApiPropertyOptional({ description: 'Up to 2 decimals.' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  other?: number;

  @ApiPropertyOptional({
    description:
      'Approximate value of the taxes of the item (Lei 12.741/2012), up to 2 decimals. Left out, RGNotas fills it from the IBPT table (by NCM and the UF of the issuer); what you send wins.',
  })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  vTotTrib?: number;

  @ApiPropertyOptional({
    type: NfeItemTaxDto,
    description:
      'Left out, the Simples defaults of the company apply (ICMSSN102, PIS/COFINS CST 49).',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => NfeItemTaxDto)
  tax?: NfeItemTaxDto;

  @ApiPropertyOptional({
    type: [NfeItemBatchDto],
    maxItems: 500,
    description:
      'Lot and expiry of the product (`rastro`): medicines, food and agricultural inputs often need them. Up to 500 per item; the expiry cannot be before the manufacture (`BATCH_INVALID`).',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => NfeItemBatchDto)
  batches?: NfeItemBatchDto[];
}

/** The `card` group: cards, PIX and other electronic payments (NF-e and NFC-e). */
export class NfceCardDto {
  @ApiPropertyOptional({
    enum: [1, 2],
    default: 2,
    description:
      '1 payment integrated with the sales system (needs `cnpj` and `cAut`), 2 not integrated.',
  })
  @IsOptional()
  @NumericOption('tpIntegra', [1, 2])
  tpIntegra?: 1 | 2;

  @ApiPropertyOptional({ description: 'CNPJ of the payment institution.' })
  @IsOptional()
  @IsString()
  @MaxLength(18)
  cnpj?: string;

  @ApiPropertyOptional({
    example: '01',
    description: 'Card brand, 2 digits (table of the NT).',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}$/)
  tBand?: string;

  @ApiPropertyOptional({ description: 'Authorization number.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  cAut?: string;

  @ApiPropertyOptional({
    description:
      'CNPJ of who receives the payment (CNPJReceb), usually the issuer itself. Part of the integrated payment some states ask for, such as Goiás.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(18)
  cnpjReceb?: string;

  @ApiPropertyOptional({
    maxLength: 40,
    example: 'POS-01',
    description:
      'Id of the payment terminal (idTermPag), as the card machine or the acquirer shows it.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  idTermPag?: string;
}

export class NfePaymentDto {
  @ApiProperty({
    example: '17',
    description: 'Payment means (tPag), 2 digits.',
  })
  @IsString()
  @Matches(/^\d{2}$/)
  tPag!: string;

  @ApiProperty({ description: 'Up to 2 decimals.', example: 20 })
  @IsNumber(money)
  @Min(0)
  amount!: number;

  @ApiPropertyOptional({
    type: NfceCardDto,
    description:
      'Cards, PIX and other electronic payments. The SEFAZ requires it with `tPag` 03, 04 and 17 (rejection 391): left out, RGNotas sends `tpIntegra` 2 (not integrated).',
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => NfceCardDto)
  card?: NfceCardDto;
}

export class NfeInstallmentDto {
  @ApiProperty({ example: '2027-01-30', description: 'Due date (YYYY-MM-DD).' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dueDate!: string;

  @ApiProperty({ example: 100, description: 'Up to 2 decimals.' })
  @IsNumber(money)
  @Min(0)
  amount!: number;
}

/** The `cobr` group of the NF-e: the invoice and its installments. */
export class NfeBillingDto {
  @ApiPropertyOptional({
    maxLength: 60,
    description: 'Invoice number (nFat). Left out, the NF-e number.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  invoiceNumber?: string;

  @ApiPropertyOptional({
    description: 'Discount of the invoice (vDesc), up to 2 decimals.',
  })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  discount?: number;

  @ApiProperty({
    type: [NfeInstallmentDto],
    minItems: 1,
    maxItems: 120,
    description:
      'Installments (dup), numbered 001, 002... in the order of their due dates.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(120)
  @ValidateNested({ each: true })
  @Type(() => NfeInstallmentDto)
  installments!: NfeInstallmentDto[];
}

export class NfeCarrierDto {
  @ApiPropertyOptional({
    description: 'CPF or CNPJ of the carrier.',
    example: '11222333000181',
  })
  @IsOptional()
  @IsString()
  @MaxLength(18)
  taxId?: string;

  @ApiPropertyOptional({ maxLength: 60, example: 'Transportes Rápidos Ltda' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({
    description: 'State registration (digits) or ISENTO.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  stateRegistration?: string;

  @ApiPropertyOptional({
    maxLength: 60,
    description: 'Street, number and district in one line.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  address?: string;

  @ApiPropertyOptional({ maxLength: 60, example: 'Goiânia' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  city?: string;

  @ApiPropertyOptional({ example: 'GO', minLength: 2, maxLength: 2 })
  @IsOptional()
  @IsString()
  @MaxLength(2)
  state?: string;
}

export class NfeVehicleDto {
  @ApiProperty({
    example: 'ABC1D23',
    description: 'Plate: 7 letters and digits (a hyphen is ignored).',
  })
  @IsString()
  @MinLength(7)
  @MaxLength(8)
  plate!: string;

  @ApiPropertyOptional({ example: 'GO', minLength: 2, maxLength: 2 })
  @IsOptional()
  @IsString()
  @MaxLength(2)
  state?: string;

  @ApiPropertyOptional({
    maxLength: 20,
    description:
      'RNTC (Registro Nacional de Transportadores Rodoviários de Carga).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  rntc?: string;
}

export class NfeVolumeDto {
  @ApiPropertyOptional({ example: 2, description: 'Number of volumes.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 0, allowNaN: false, allowInfinity: false })
  @Min(0)
  quantity?: number;

  @ApiPropertyOptional({ maxLength: 60, example: 'CAIXA' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  species?: string;

  @ApiPropertyOptional({ maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  brand?: string;

  @ApiPropertyOptional({ maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  numbering?: string;

  @ApiPropertyOptional({
    example: 12.5,
    description: 'Net weight in kilograms, up to 3 decimals.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @Min(0)
  netWeight?: number;

  @ApiPropertyOptional({
    example: 13,
    description: 'Gross weight in kilograms, up to 3 decimals.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @Min(0)
  grossWeight?: number;
}

/** The `transp` group of the NF-e: freight mode, carrier, vehicle and volumes. */
export class NfeTransportDto {
  @ApiProperty({
    enum: [0, 1, 2, 3, 4, 9],
    example: 0,
    description:
      'Freight mode (modFrete): 0 by the sender (CIF), 1 by the recipient (FOB), 2 by a third party, 3 own transport of the sender, 4 own transport of the recipient, 9 no transport.',
  })
  @NumericOption('modFrete', [0, 1, 2, 3, 4, 9])
  modFrete!: number;

  @ApiPropertyOptional({ type: NfeCarrierDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => NfeCarrierDto)
  carrier?: NfeCarrierDto;

  @ApiPropertyOptional({ type: NfeVehicleDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => NfeVehicleDto)
  vehicle?: NfeVehicleDto;

  @ApiPropertyOptional({ type: [NfeVolumeDto], maxItems: 100 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => NfeVolumeDto)
  volumes?: NfeVolumeDto[];
}

/** Body of `POST /v1/invoices/validate` (and, later, `POST /v1/invoices` (`type: "nfe"`)). */
export class NfeRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  companyId!: string;

  @ApiPropertyOptional({
    maxLength: 60,
    description: 'Defaults to the one of the company.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  natOp?: string;

  @ApiPropertyOptional({
    enum: [1, 2, 4],
    default: 1,
    description:
      'Purpose (finNFe): 1 normal, 2 complementar, 4 devolução. 2 and 4 need `references`. A devolução uses return CFOPs (1202, 2202, 5202, 6202, 1411, 5411...) and one payment `{ "tPag": "90", "amount": 0 }`.',
  })
  @IsOptional()
  @NumericOption('finNfe', [1, 2, 3, 4])
  finNfe?: number;

  @ApiPropertyOptional({
    enum: [0, 1],
    default: 1,
    description:
      'Direction (tpNF): 1 saída, 0 entrada. An entrada is only a devolução (finNfe 4) of goods a customer sends back, with CFOP 1xxx inside the state or 2xxx from another state.',
  })
  @IsOptional()
  @NumericOption('tpNf', [0, 1])
  tpNf?: number;

  @ApiPropertyOptional({
    type: [String],
    maxItems: 99,
    example: ['35261211222333000181550010000000011000000014'],
    description:
      'Access keys (44 characters) of the notes this one refers to (`NFref/refNFe`): the sale returned or the note complemented.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(99)
  @IsString({ each: true })
  @Matches(/^[0-9A-Za-z ]{44,60}$/, { each: true })
  references?: string[];

  @ApiPropertyOptional({
    enum: [1, 2],
    default: 1,
    description: 'DANFE layout: 1 portrait, 2 landscape.',
  })
  @IsOptional()
  @NumericOption('tpImp', [1, 2])
  tpImp?: number;

  @ApiProperty({ type: NfeRecipientDto })
  @IsObject()
  @ValidateNested()
  @Type(() => NfeRecipientDto)
  recipient!: NfeRecipientDto;

  @ApiProperty({ type: [NfeItemDto], minItems: 1, maxItems: 990 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(990)
  @ValidateNested({ each: true })
  @Type(() => NfeItemDto)
  items!: NfeItemDto[];

  @ApiProperty({ type: [NfePaymentDto], minItems: 1, maxItems: 100 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => NfePaymentDto)
  payments!: NfePaymentDto[];

  @ApiPropertyOptional({ description: 'Change (vTroco), up to 2 decimals.' })
  @IsOptional()
  @IsNumber(money)
  @Min(0)
  change?: number;

  @ApiPropertyOptional({
    type: NfeBillingDto,
    description:
      'Sale paid in installments (cobr): the invoice and its installments. Their sum cannot pass the total of the note, and no due date can be before today.',
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => NfeBillingDto)
  billing?: NfeBillingDto;

  @ApiPropertyOptional({
    type: NfeTransportDto,
    description:
      'Freight (transp). Left out, the NF-e goes with modFrete 9 (no transport). Carrier, vehicle and volumes need a mode other than 9.',
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => NfeTransportDto)
  transport?: NfeTransportDto;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  additionalInfo?: string;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  externalId?: string;

  @ApiPropertyOptional({
    default: true,
    description:
      'Send the XML and the DANFE to the e-mail of the recipient once the NF-e is authorized. Only when the recipient has an e-mail; never in the dry-run.',
  })
  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;
}
