import { XMLParser } from 'fast-xml-parser';

/** The supplier of a purchase note, as the recipient of the devolução. */
export interface ReturnSupplier {
  taxId: string;
  name: string;
  /** "1" contribuinte, "2" isento, "9" não contribuinte. */
  indIeDest: '1' | '2' | '9';
  stateRegistration: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  zip: string;
  cityCode: string;
  city: string;
  state: string;
}

/** One item of the purchase, ready to go back with its devolução CFOP (empty when unknown). */
export interface ReturnItem {
  code: string;
  description: string;
  ncm: string;
  /** The CFOP the supplier used. */
  purchaseCfop: string;
  /** The devolução CFOP (5202, 6411...); empty when the purchase CFOP has none known. */
  cfop: string;
  unit: string;
  /** Decimal text as in the XML (dot). */
  quantity: string;
  unitPrice: string;
  discount: string | null;
  freight: string | null;
  insurance: string | null;
  other: string | null;
}

/** Amounts of the purchase the devolução does not carry by itself, for the person to review. */
export type ReturnWarning = 'ipi' | 'icms_st' | 'cfop_unknown';

export interface PurchaseReturnDraft {
  accessKey: string;
  number: string;
  supplier: ReturnSupplier;
  items: ReturnItem[];
  warnings: ReturnWarning[];
}

/**
 * The devolução of each purchase operation (the supplier's CFOP): 101 → 201 (comprado para
 * industrialização), 102 → 202 (para comercialização), 401/403/405 → 411 (com ICMS-ST). The first digit
 * stays: a purchase from the same state (5) goes back as 5, from another state (6) as 6.
 */
const RETURN_OF: Record<string, string> = {
  '101': '201',
  '102': '202',
  '401': '411',
  '403': '411',
  '405': '411',
};

export function purchaseReturnCfop(purchaseCfop: string): string {
  const match = /^([56])(\d{3})$/.exec(purchaseCfop.trim());
  const operation = match ? RETURN_OF[match[2]] : undefined;
  return match && operation ? `${match[1]}${operation}` : '';
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (name) => name === 'det',
});

type Node = Record<string, unknown>;
const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
const node = (value: unknown): Node =>
  value && typeof value === 'object' ? (value as Node) : {};
/** An optional amount: null when absent or zero. */
const amount = (value: unknown): string | null => {
  const raw = text(value);
  return raw && Number(raw) > 0 ? raw : null;
};
/** True when any tax group of the item has this amount above zero. */
const hasAmount = (group: Node, field: string): boolean =>
  Object.values(group).some((inner) => Number(text(node(inner)[field])) > 0);

/**
 * The devolução of a purchase note (its full XML, `nfeProc` or `NFe`): the supplier becomes the
 * recipient and every item goes back with the devolução CFOP. Returns null when the XML is not an NF-e
 * de saída (tpNF 1) the supplier issued.
 */
export function purchaseReturnDraft(xml: string): PurchaseReturnDraft | null {
  const doc = node(parser.parse(xml));
  const nfe = node(node(doc.nfeProc).NFe ?? doc.NFe);
  const inf = node(nfe.infNFe);
  const ide = node(inf.ide);
  const emit = node(inf.emit);
  if (text(ide.tpNF) !== '1' || !text(emit.xNome)) return null;
  const address = node(emit.enderEmit);
  const ie = text(emit.IE).toUpperCase();
  const supplier: ReturnSupplier = {
    taxId: text(emit.CNPJ) || text(emit.CPF),
    name: text(emit.xNome).slice(0, 60),
    indIeDest: ie === 'ISENTO' ? '2' : /^\d+$/.test(ie) ? '1' : '9',
    stateRegistration: /^\d+$/.test(ie) ? ie : '',
    street: text(address.xLgr),
    number: text(address.nro),
    complement: text(address.xCpl),
    district: text(address.xBairro),
    zip: text(address.CEP),
    cityCode: text(address.cMun),
    city: text(address.xMun),
    state: text(address.UF),
  };
  const warnings = new Set<ReturnWarning>();
  const dets = Array.isArray(inf.det) ? (inf.det as unknown[]) : [];
  const items = dets.map((det): ReturnItem => {
    const prod = node(node(det).prod);
    const imposto = node(node(det).imposto);
    if (Number(text(node(node(imposto.IPI).IPITrib).vIPI)) > 0)
      warnings.add('ipi');
    if (
      hasAmount(node(imposto.ICMS), 'vICMSST') ||
      hasAmount(node(imposto.ICMS), 'vICMSSTRet')
    )
      warnings.add('icms_st');
    const purchaseCfop = text(prod.CFOP);
    const cfop = purchaseReturnCfop(purchaseCfop);
    if (!cfop) warnings.add('cfop_unknown');
    return {
      code: text(prod.cProd).slice(0, 60),
      description: text(prod.xProd).slice(0, 120),
      ncm: text(prod.NCM),
      purchaseCfop,
      cfop,
      unit: text(prod.uCom).slice(0, 6) || 'UN',
      quantity: text(prod.qCom),
      unitPrice: text(prod.vUnCom),
      discount: amount(prod.vDesc),
      freight: amount(prod.vFrete),
      insurance: amount(prod.vSeg),
      other: amount(prod.vOutro),
    };
  });
  const key = text(node(inf)['@Id']).replace(/^NFe/, '');
  return {
    accessKey: key,
    number: text(ide.nNF),
    supplier,
    items,
    warnings: [...warnings],
  };
}
