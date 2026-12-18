import { XMLParser } from 'fast-xml-parser';
import type { ProductColumn } from './product-sheet';

/** Files read in one go; a purchase XML is a few kilobytes. */
export const MAX_PURCHASE_FILES = 100;
/** Purchase prices may raise the sale price by up to this much (percent). */
export const MAX_MARKUP_PERCENT = 1000;

export type PurchaseFileError = 'unreadable' | 'not_nfe';

/** What one purchase XML had: who sold, which note, and whether it was bought by this company. */
export interface PurchaseFile {
  name: string;
  error: PurchaseFileError | null;
  issuerName: string | null;
  issuerTaxId: string | null;
  number: string | null;
  items: number;
  /** The note was issued to another CNPJ (it is still read: the person decides). */
  otherRecipient: boolean;
}

export interface PurchaseItem {
  /** Position of the item in the note (`nItem`). */
  item: number;
  cells: Partial<Record<ProductColumn, string>>;
  /** Quantity bought (`qCom`), in the supplier's unit. */
  quantity: string;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  removeNSPrefix: true,
  processEntities: false,
  isArray: (name) => name === 'det',
});

type Tree = Record<string, unknown>;
const tree = (value: unknown): Tree | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Tree)
    : undefined;
const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/** ICMS situations where the tax was already paid by substitution: the resale is CFOP 5405 and CSOSN 500. */
const ST_CST = new Set(['10', '30', '60', '70']);
const ST_CSOSN = new Set(['201', '202', '203', '500']);

function icmsOf(imposto: Tree | undefined): {
  origin: string;
  st: boolean;
} {
  const icms = tree(imposto?.ICMS);
  const group = icms ? tree(Object.values(icms)[0]) : undefined;
  const cst = text(group?.CST);
  const csosn = text(group?.CSOSN);
  return {
    origin: text(group?.orig),
    st: ST_CST.has(cst) || ST_CSOSN.has(csosn),
  };
}

/** The purchase price plus the markup, in reais: 2 decimals with a markup, otherwise as bought (up to 4). */
export function salePrice(purchase: string, markupPercent: number): string {
  const value = Number(purchase);
  if (!Number.isFinite(value) || value < 0) return purchase;
  if (markupPercent <= 0) return String(Math.round(value * 10_000) / 10_000);
  return (Math.round(value * (100 + markupPercent)) / 100).toFixed(2);
}

const amount = (value: unknown): number => {
  const parsed = Number(text(value));
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * What one unit really cost, in reais with up to 4 decimals: the item value less its discount, plus
 * the freight, insurance and other costs split onto it, plus the IPI and the ICMS paid by
 * substitution (with its FCP), all over the quantity bought (`qCom`). A Simples company takes no
 * credit of these taxes, so they are part of the cost. Empty when the quantity is not readable.
 */
export function unitCost(prod: Tree, imposto?: Tree): string {
  const quantity = amount(prod.qCom);
  if (quantity <= 0) return '';
  const icms = tree(imposto?.ICMS);
  const group = icms ? tree(Object.values(icms)[0]) : undefined;
  const ipi = tree(tree(imposto?.IPI)?.IPITrib);
  // vProd is required by the layout; a file without it falls back to the unit price.
  const goods = text(prod.vProd)
    ? amount(prod.vProd)
    : amount(prod.vUnCom) * quantity;
  const total =
    goods -
    amount(prod.vDesc) +
    amount(prod.vFrete) +
    amount(prod.vSeg) +
    amount(prod.vOutro) +
    amount(ipi?.vIPI) +
    amount(group?.vICMSST) +
    amount(group?.vFCPST);
  if (total < 0) return '';
  return String(Math.round((total / quantity) * 10_000) / 10_000);
}

/**
 * Reads the items of an NF-e (model 55) received from a supplier, as product rows: description,
 * supplier code, GTIN, NCM, CEST, unit and price. CFOP and CSOSN are only suggested for goods with
 * ICMS already paid by substitution (5405 and 500); the rest follows the company.
 */
export function readPurchaseXml(
  name: string,
  bytes: Buffer,
  companyTaxId: string,
  markupPercent: number,
): { file: PurchaseFile; items: PurchaseItem[] } {
  const empty: PurchaseFile = {
    name,
    error: 'unreadable',
    issuerName: null,
    issuerTaxId: null,
    number: null,
    items: 0,
    otherRecipient: false,
  };
  const source = bytes.toString('utf8').replace(/^\uFEFF/, '');
  // No document type, so no entity can expand inside the file.
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) return { file: empty, items: [] };
  let root: Tree | undefined;
  try {
    root = tree(parser.parse(source, true));
  } catch {
    return { file: empty, items: [] };
  }
  const nfe = tree(tree(root?.nfeProc)?.NFe) ?? tree(root?.NFe);
  const inf = tree(nfe?.infNFe);
  const ide = tree(inf?.ide);
  if (!inf || !ide || text(ide.mod) !== '55')
    return { file: { ...empty, error: 'not_nfe' }, items: [] };

  const emit = tree(inf.emit);
  const dest = tree(inf.dest);
  const recipient = text(dest?.CNPJ) || text(dest?.CPF);
  const company = companyTaxId.replace(/\D/g, '');
  const items: PurchaseItem[] = [];
  for (const [index, det] of ((inf.det as unknown[]) ?? []).entries()) {
    const entry = tree(det);
    const prod = tree(entry?.prod);
    if (!prod) continue;
    const { origin, st } = icmsOf(tree(entry?.imposto));
    const gtin = text(prod.cEAN) || text(prod.cEANTrib);
    items.push({
      item: Number(text(entry?.['@_nItem'])) || index + 1,
      quantity: text(prod.qCom),
      cells: {
        descricao: text(prod.xProd),
        codigo: text(prod.cProd),
        gtin,
        ncm: text(prod.NCM),
        cest: text(prod.CEST),
        unidade: text(prod.uCom),
        preco: salePrice(text(prod.vUnCom), markupPercent),
        custo: unitCost(prod, tree(entry?.imposto)),
        origem: origin,
        ...(st ? { cfop: '5405', csosn: '500' } : {}),
      },
    });
  }
  return {
    file: {
      name,
      error: null,
      issuerName: text(emit?.xFant) || text(emit?.xNome) || null,
      issuerTaxId: text(emit?.CNPJ) || text(emit?.CPF) || null,
      number: text(ide.nNF) || null,
      items: items.length,
      otherRecipient:
        recipient !== '' && company !== '' && recipient !== company,
    },
    items,
  };
}
