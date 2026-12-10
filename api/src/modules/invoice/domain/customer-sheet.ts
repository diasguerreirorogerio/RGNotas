import { foldHeader } from '@/modules/import/domain/columns';
import { parseCustomerTaxId } from '@/shared/tax-id';
import { CUSTOMER_NAME_MAX } from './customer-directory';
import type { CustomerAddress, CustomerNfeData } from './customer-directory';

/** Rows read from one customer spreadsheet. */
export const MAX_CUSTOMER_SHEET_ROWS = 2000;

export const CUSTOMER_COLUMNS = [
  'documento',
  'nome',
  'email',
  'logradouro',
  'numero',
  'complemento',
  'bairro',
  'cep',
  'cidade',
  'codigoMunicipio',
  'uf',
  'indicadorIe',
  'inscricaoEstadual',
] as const;
export type CustomerColumn = (typeof CUSTOMER_COLUMNS)[number];

/** Header spellings accepted per column, already folded (see `foldHeader`). */
const ALIASES: Record<CustomerColumn, string[]> = {
  documento: [
    'documento',
    'cpfcnpj',
    'cnpjcpf',
    'cpf',
    'cnpj',
    'doc',
    'taxid',
    'document',
  ],
  nome: [
    'nome',
    'razaosocial',
    'nomerazaosocial',
    'cliente',
    'nomedocliente',
    'name',
    'customer',
  ],
  email: ['email', 'emaildocliente', 'mail'],
  logradouro: ['logradouro', 'endereco', 'rua', 'street', 'address'],
  numero: ['numero', 'num', 'nro', 'number'],
  complemento: ['complemento', 'compl', 'complement'],
  bairro: ['bairro', 'district', 'neighborhood'],
  cep: ['cep', 'codigopostal', 'zip', 'zipcode'],
  cidade: ['cidade', 'municipio', 'city'],
  codigoMunicipio: [
    'codigomunicipio',
    'codigodomunicipio',
    'codmunicipio',
    'ibge',
    'codigoibge',
    'citycode',
  ],
  uf: ['uf', 'estado', 'state'],
  indicadorIe: ['indicadorie', 'indiedest', 'contribuinte', 'contribuinteicms'],
  inscricaoEstadual: ['inscricaoestadual', 'ie', 'stateregistration'],
};

const BY_ALIAS = new Map<string, CustomerColumn>(
  (Object.entries(ALIASES) as [CustomerColumn, string[]][]).flatMap(
    ([key, list]) => list.map((alias) => [alias, key] as const),
  ),
);

export function customerColumnFor(header: string): CustomerColumn | undefined {
  return BY_ALIAS.get(foldHeader(header));
}

export type CustomerRowErrorCode = 'required' | 'invalid' | 'too_long';
export type CustomerRowError = {
  field: CustomerColumn;
  code: CustomerRowErrorCode;
};

export interface ImportedCustomer extends CustomerNfeData {
  taxId: string;
  name: string;
  email: string | null;
}

export type CustomerRowResult =
  | { ok: true; customer: ImportedCustomer }
  | { ok: false; errors: CustomerRowError[] };

const ADDRESS_FIELDS: CustomerColumn[] = [
  'logradouro',
  'numero',
  'bairro',
  'cep',
  'cidade',
  'codigoMunicipio',
  'uf',
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Excel drops leading zeros of numbers: a CPF read as 10 digits or a CNPJ as 13 gets the zero back. */
function taxIdOf(raw: string): string {
  const cleaned = raw.replace(/[.\s/-]/g, '');
  if (/^\d{10}$/.test(cleaned) || /^\d{13}$/.test(cleaned))
    return `0${cleaned}`;
  return cleaned;
}

/** "1", "contribuinte", "2", "isento", "9", "não contribuinte". */
function indIeDestOf(raw: string): 1 | 2 | 9 | null | undefined {
  const folded = foldHeader(raw);
  if (!folded) return null;
  if (folded === '1' || folded.startsWith('contribuinte')) return 1;
  if (folded === '2' || folded.startsWith('isento')) return 2;
  if (folded === '9' || folded.startsWith('naocontribuinte')) return 9;
  return undefined;
}

/**
 * Turns one spreadsheet row into a customer. The address is all or nothing: once any address
 * column has a value, every required part must be there (the NF-e needs the whole address).
 */
export function readCustomerRow(
  cells: Partial<Record<CustomerColumn, string>>,
): CustomerRowResult {
  const errors: CustomerRowError[] = [];
  const fail = (field: CustomerColumn, code: CustomerRowErrorCode) =>
    errors.push({ field, code });
  const value = (field: CustomerColumn) =>
    (cells[field] ?? '').replace(/\s+/g, ' ').trim();

  const rawTaxId = value('documento');
  const parsed = rawTaxId ? parseCustomerTaxId(taxIdOf(rawTaxId)) : null;
  if (!rawTaxId) fail('documento', 'required');
  else if (!parsed) fail('documento', 'invalid');

  const name = value('nome');
  if (!name) fail('nome', 'required');
  else if (name.length > CUSTOMER_NAME_MAX) fail('nome', 'too_long');

  const email = value('email') || null;
  if (email && (email.length > 255 || !EMAIL.test(email)))
    fail('email', 'invalid');

  let address: CustomerAddress | null = null;
  const anyAddress = [...ADDRESS_FIELDS, 'complemento' as const].some(
    (field) => value(field) !== '',
  );
  if (anyAddress) {
    for (const field of ADDRESS_FIELDS)
      if (!value(field)) fail(field, 'required');
    for (const field of [
      'logradouro',
      'numero',
      'complemento',
      'bairro',
      'cidade',
    ] as const)
      if (value(field).length > 60) fail(field, 'too_long');
    let zip = value('cep').replace(/\D/g, '');
    if (zip.length === 7) zip = `0${zip}`;
    if (value('cep') && zip.length !== 8) fail('cep', 'invalid');
    const cityCode = value('codigoMunicipio').replace(/\D/g, '');
    if (value('codigoMunicipio') && !/^\d{7}$/.test(cityCode))
      fail('codigoMunicipio', 'invalid');
    const state = value('uf').toUpperCase();
    if (value('uf') && !/^[A-Z]{2}$/.test(state)) fail('uf', 'invalid');
    address = {
      street: value('logradouro'),
      number: value('numero'),
      complement: value('complemento') || null,
      district: value('bairro'),
      zip,
      cityCode,
      city: value('cidade'),
      state,
    };
  }

  const indIeDest = indIeDestOf(value('indicadorIe'));
  if (indIeDest === undefined) fail('indicadorIe', 'invalid');
  const stateRegistration = value('inscricaoEstadual') || null;
  if (stateRegistration && stateRegistration.length > 20)
    fail('inscricaoEstadual', 'too_long');

  if (errors.length > 0 || !parsed) return { ok: false, errors };
  return {
    ok: true,
    customer: {
      taxId: parsed.value,
      name,
      email,
      ...(address ? { address } : {}),
      ...(indIeDest ? { indIeDest } : {}),
      ...(stateRegistration ? { stateRegistration } : {}),
    },
  };
}
