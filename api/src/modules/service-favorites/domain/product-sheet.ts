import { foldHeader } from '@/modules/import/domain/columns';
import type { NewServiceFavorite } from './service-favorite';

/** Rows read from one product spreadsheet; the catalog itself holds up to 500. */
export const MAX_PRODUCT_SHEET_ROWS = 1000;
export const PRODUCT_DESCRIPTION_MAX = 120;
export const PRODUCT_CODE_MAX = 60;
export const PRODUCT_PRICE_MAX = 99_999_999_999;

export const PRODUCT_COLUMNS = [
  'descricao',
  'codigo',
  'gtin',
  'ncm',
  'cest',
  'cfop',
  'unidade',
  'preco',
  'csosn',
  'origem',
  'custo',
] as const;
export type ProductColumn = (typeof PRODUCT_COLUMNS)[number];

/** Header spellings accepted per column, already folded (see `foldHeader`). */
const ALIASES: Record<ProductColumn, string[]> = {
  descricao: [
    'descricao',
    'descricaodoproduto',
    'descricaoproduto',
    'produto',
    'nome',
    'nomedoproduto',
    'xprod',
    'description',
    'product',
    'name',
  ],
  codigo: [
    'codigo',
    'codigodoproduto',
    'codigoproduto',
    'cod',
    'sku',
    'referencia',
    'ref',
    'cprod',
    'code',
  ],
  gtin: ['gtin', 'ean', 'codigodebarras', 'codigobarras', 'cean', 'barcode'],
  ncm: ['ncm', 'codigoncm'],
  cest: ['cest', 'codigocest'],
  cfop: ['cfop'],
  unidade: ['unidade', 'un', 'und', 'unid', 'ucom', 'unidadecomercial', 'unit'],
  preco: [
    'preco',
    'precounitario',
    'precodevenda',
    'precovenda',
    'valor',
    'valorunitario',
    'vuncom',
    'price',
    'unitprice',
  ],
  csosn: ['csosn'],
  origem: ['origem', 'origemdamercadoria', 'orig', 'origin'],
  custo: [
    'custo',
    'precodecusto',
    'precocusto',
    'custounitario',
    'valordecusto',
    'precodecompra',
    'precocompra',
    'cost',
    'costprice',
  ],
};

const BY_ALIAS = new Map<string, ProductColumn>(
  (Object.entries(ALIASES) as [ProductColumn, string[]][]).flatMap(
    ([key, list]) => list.map((alias) => [alias, key] as const),
  ),
);

export function productColumnFor(header: string): ProductColumn | undefined {
  return BY_ALIAS.get(foldHeader(header));
}

export type ProductRowErrorCode = 'required' | 'invalid' | 'too_long';
export type ProductRowError = {
  field: ProductColumn;
  code: ProductRowErrorCode;
};

export type ProductRowResult =
  | { ok: true; product: NewServiceFavorite }
  | { ok: false; errors: ProductRowError[] };

const CSOSN = new Set(['101', '102', '400', '500']);

function digits(value: string | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

/** Excel drops leading zeros of numbers: an NCM read as 7 digits or a CEST as 6 gets the zero back. */
function padded(value: string, size: number): string {
  return value.length === size - 1 ? `0${value}` : value;
}

/**
 * "R$ 1.234,56" and "1234,56" use the Brazilian marks; "1234.56" (what Excel and most systems export)
 * uses the dot. Returns NaN when the text is not a price.
 */
export function parsePrice(raw: string): number {
  let text = raw.replace(/R\$|\s/gi, '');
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return Number.NaN;
  return Number(text);
}

function decimals(value: string): number {
  const dot = value.indexOf('.');
  return dot < 0 ? 0 : value.length - dot - 1;
}

/** Turns one spreadsheet row into a product, with the same rules as saving one by hand. */
export function readProductRow(
  cells: Partial<Record<ProductColumn, string>>,
): ProductRowResult {
  const errors: ProductRowError[] = [];
  const fail = (field: ProductColumn, code: ProductRowErrorCode) =>
    errors.push({ field, code });

  const description = (cells.descricao ?? '').replace(/\s+/g, ' ').trim();
  if (!description) fail('descricao', 'required');
  else if (description.length > PRODUCT_DESCRIPTION_MAX)
    fail('descricao', 'too_long');

  const code = (cells.codigo ?? '').trim();
  if (code.length > PRODUCT_CODE_MAX) fail('codigo', 'too_long');

  let gtin: string | null = null;
  const rawGtin = (cells.gtin ?? '').trim();
  if (rawGtin && !/^sem\s*gtin$/i.test(rawGtin)) {
    gtin = digits(rawGtin);
    if (!/^\d{8}$|^\d{12,14}$/.test(gtin)) fail('gtin', 'invalid');
  }

  const ncm = padded(digits(cells.ncm), 8);
  if (!cells.ncm?.trim()) fail('ncm', 'required');
  else if (!/^\d{8}$/.test(ncm)) fail('ncm', 'invalid');

  const cest = cells.cest?.trim() ? padded(digits(cells.cest), 7) : null;
  if (cest !== null && !/^\d{7}$/.test(cest)) fail('cest', 'invalid');

  const cfop = cells.cfop?.trim() ? digits(cells.cfop) : null;
  if (cfop !== null && !/^\d{4}$/.test(cfop)) fail('cfop', 'invalid');

  const unit = (cells.unidade ?? '').trim().toUpperCase() || 'UN';
  if (unit.length > 6) fail('unidade', 'too_long');

  let unitPrice = Number.NaN;
  const rawPrice = (cells.preco ?? '').trim();
  if (!rawPrice) fail('preco', 'required');
  else {
    unitPrice = parsePrice(rawPrice);
    if (
      !Number.isFinite(unitPrice) ||
      unitPrice > PRODUCT_PRICE_MAX ||
      decimals(String(unitPrice)) > 4
    )
      fail('preco', 'invalid');
  }

  const csosn = cells.csosn?.trim() ? digits(cells.csosn) : null;
  if (csosn !== null && !CSOSN.has(csosn)) fail('csosn', 'invalid');

  let origin: number | null = null;
  const rawOrigin = (cells.origem ?? '').trim();
  if (rawOrigin) {
    // "0 - Nacional" and "0" both mean 0.
    const match = /^(\d)(?:\D|$)/.exec(rawOrigin);
    if (match && Number(match[1]) <= 8) origin = Number(match[1]);
    else fail('origem', 'invalid');
  }

  // Optional: an empty cell keeps the cost already saved.
  let costPrice: number | null = null;
  const rawCost = (cells.custo ?? '').trim();
  if (rawCost) {
    costPrice = parsePrice(rawCost);
    if (
      !Number.isFinite(costPrice) ||
      costPrice > PRODUCT_PRICE_MAX ||
      decimals(String(costPrice)) > 4
    )
      fail('custo', 'invalid');
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    product: {
      kind: 'product',
      label: description,
      description,
      code,
      gtin,
      ncm,
      cest,
      cfop,
      unit,
      unitPrice,
      csosn,
      origin,
      costPrice,
    },
  };
}
