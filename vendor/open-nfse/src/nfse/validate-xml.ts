import { XsdValidationError, type XsdViolation } from '../errors/validation.js';
import {
  RTC_NT009_R1_SCHEMAS,
  RTC_V1_01_SCHEMAS,
  RTC_V1_02_SCHEMAS,
  type RtcSchemaFile,
} from './_rtc-schemas.generated.js';
import { DEFAULT_DPS_LAYOUT, type DpsLayout } from './layout.js';

const DPS_SCHEMA_FILE = 'DPS_v1.01.xsd';
const PED_REG_EVENTO_SCHEMA_FILE = 'pedRegEvento_v1.01.xsd';
const EVENTO_SCHEMA_FILE = 'evento_v1.01.xsd';

/** Bundle de XSDs de cada layout. No v1.02 os arquivos trocam `_v1.01` por `_v1.02` no nome. */
function bundleFor(layout: DpsLayout, mainSchemaFile: string) {
  if (layout === 'nt009-v1.02')
    return { schemas: RTC_V1_02_SCHEMAS, main: mainSchemaFile.replace('_v1.01.xsd', '_v1.02.xsd') };
  return {
    schemas: layout === 'nt009-r1' ? RTC_NT009_R1_SCHEMAS : RTC_V1_01_SCHEMAS,
    main: mainSchemaFile,
  };
}

export interface ValidateDpsXmlOptions {
  /**
   * Quando `false`, retorna a lista de violações ao invés de lançar.
   * Útil para coletar todos os erros de uma DPS antes de decidir o que fazer.
   * Default: `true` (lança `XsdValidationError` se inválido).
   */
  readonly throwOnInvalid?: boolean;
  /** Leiaute (bundle de XSDs) contra o qual validar. Default `'v1.01'`. Ver {@link DpsLayout}. */
  readonly layout?: DpsLayout;
}

export interface ValidateDpsXmlResult {
  readonly valid: boolean;
  readonly violations: readonly XsdViolation[];
}

/**
 * Valida um XML de DPS contra o schema RTC v1.01 usando libxml2 (via WASM).
 *
 * Por default lança `XsdValidationError` se inválido. Passe `throwOnInvalid: false`
 * para obter `{ valid, violations }` sem lançar.
 *
 * **Nota**: a primeira chamada carrega o runtime WASM do libxml2 (~1 MB). As
 * chamadas seguintes reusam o runtime, então em cargas repetitivas (emissão em
 * lote) a amortização é quase imediata.
 */
export async function validateDpsXml(
  xml: string,
  options?: ValidateDpsXmlOptions & { throwOnInvalid?: true },
): Promise<undefined>;
export async function validateDpsXml(
  xml: string,
  options: ValidateDpsXmlOptions & { throwOnInvalid: false },
): Promise<ValidateDpsXmlResult>;
export async function validateDpsXml(
  xml: string,
  options: ValidateDpsXmlOptions & { throwOnInvalid: true },
): Promise<undefined>;
export async function validateDpsXml(
  xml: string,
  options?: ValidateDpsXmlOptions,
): Promise<ValidateDpsXmlResult | undefined> {
  return validateAgainst(xml, DPS_SCHEMA_FILE, 'dps.xml', options);
}

/**
 * Valida um XML de pedRegEvento (cancelamento/substituição/etc, 101101/105102/...)
 * contra o schema RTC v1.01. Mesmo contrato de `validateDpsXml`.
 */
export async function validatePedRegEventoXml(xml: string): Promise<undefined>;
export async function validatePedRegEventoXml(
  xml: string,
  options: { throwOnInvalid: false },
): Promise<ValidateDpsXmlResult>;
export async function validatePedRegEventoXml(
  xml: string,
  options: { throwOnInvalid: true },
): Promise<undefined>;
export async function validatePedRegEventoXml(
  xml: string,
  options?: ValidateDpsXmlOptions,
): Promise<ValidateDpsXmlResult | undefined> {
  return validateAgainst(xml, PED_REG_EVENTO_SCHEMA_FILE, 'pedRegEvento.xml', options);
}

/**
 * Valida um XML de `<evento>` (a resposta da Sefin que envelopa o
 * pedRegEvento + metadados de processamento) contra o schema RTC v1.01.
 */
export async function validateEventoXml(xml: string): Promise<undefined>;
export async function validateEventoXml(
  xml: string,
  options: { throwOnInvalid: false },
): Promise<ValidateDpsXmlResult>;
export async function validateEventoXml(
  xml: string,
  options: { throwOnInvalid: true },
): Promise<undefined>;
export async function validateEventoXml(
  xml: string,
  options?: ValidateDpsXmlOptions,
): Promise<ValidateDpsXmlResult | undefined> {
  return validateAgainst(xml, EVENTO_SCHEMA_FILE, 'evento.xml', options);
}

async function validateAgainst(
  xml: string,
  mainSchemaFile: string,
  xmlLabel: string,
  options: ValidateDpsXmlOptions | undefined,
): Promise<ValidateDpsXmlResult | undefined> {
  const throwOnInvalid = options?.throwOnInvalid ?? true;
  const result = await runValidation(xml, mainSchemaFile, xmlLabel, options?.layout);

  if (result.valid) {
    return throwOnInvalid ? undefined : result;
  }
  if (throwOnInvalid) {
    throw new XsdValidationError(result.violations);
  }
  return result;
}

async function runValidation(
  xml: string,
  mainSchemaFile: string,
  xmlLabel: string,
  layout: DpsLayout = DEFAULT_DPS_LAYOUT,
): Promise<ValidateDpsXmlResult> {
  const { validateXML } = await import('xmllint-wasm');

  const bundle = bundleFor(layout, mainSchemaFile);
  const schemas: readonly RtcSchemaFile[] = bundle.schemas;
  const main = schemas.find((s) => s.fileName === bundle.main);
  if (!main) {
    throw new Error(`schema principal ${bundle.main} ausente nos bundled XSDs.`);
  }
  const preload = schemas
    .filter((s) => s.fileName !== bundle.main)
    .map((s) => ({
      fileName: s.fileName,
      contents: s.contents,
    }));

  const out = await validateXML({
    xml: [{ fileName: xmlLabel, contents: xml }],
    schema: [{ fileName: main.fileName, contents: main.contents }],
    preload,
  });

  const violations: XsdViolation[] = (out.errors ?? []).map((e) => {
    const line = typeof e.loc?.lineNumber === 'number' ? e.loc.lineNumber : undefined;
    return line !== undefined
      ? { message: e.message ?? e.rawMessage ?? 'violação desconhecida', line }
      : { message: e.message ?? e.rawMessage ?? 'violação desconhecida' };
  });

  return { valid: out.valid, violations };
}
