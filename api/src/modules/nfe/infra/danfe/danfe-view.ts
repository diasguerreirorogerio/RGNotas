import { XMLParser } from 'fast-xml-parser';
import {
  DASH,
  dash,
  formatCep,
  formatPhone,
  formatTaxId,
} from '@/modules/invoice/infra/danfse/danfse-format';

/** What the DANFE prints, already formatted. Built from the `nfeProc` (or from a bare `NFe`). */
export interface DanfeView {
  /** The 44 digits, for the barcode. */
  accessKey: string;
  /** The key in blocks of four digits. */
  accessKeyFormatted: string;
  number: string;
  series: string;
  /** `0` entry, `1` exit. */
  direction: string;
  homologation: boolean;
  natOp: string;
  /** "135260000000001 - 26/11/2026 10:00:05", or "-" while the NF-e has no protocol. */
  protocol: string;
  emitter: {
    name: string;
    addressLines: string[];
    ie: string;
    ieSt: string;
    taxId: string;
    /** The CRT with its name (NT 2026.010, item 4.2): "1 - SIMPLES NACIONAL". */
    crt: string;
  };
  recipient: {
    name: string;
    taxId: string;
    district: string;
    zip: string;
    address: string;
    city: string;
    phone: string;
    state: string;
    ie: string;
    issueDate: string;
    exitDate: string;
    exitTime: string;
  };
  issuedAt: string;
  totalValue: string;
  payments: Array<{ method: string; value: string }>;
  /** The installments of the invoice (`cobr/dup`): "001", "30/01/2027", "100,00". Empty without them. */
  installments: Array<{ number: string; dueDate: string; value: string }>;
  /** The totals, in the blocks of the NT 2026.010 model (DANFE of the tax reform). */
  totals: DanfeTotals;
  transport: Array<{ label: string; value: string }>;
  items: DanfeItem[];
  /**
   * Set for a note issued in the SVC (`tpEmis` 6 or 7): "EMITIDA EM CONTINGÊNCIA SVC-AN em
   * 26/11/2026 12:00:00. Motivo: ...". `null` for a normal note.
   */
  contingency: string | null;
  additionalInfo: string;
}

export interface DanfeCell {
  label: string;
  value: string;
}

/**
 * The totals of the NF-e. `products` and `icmsIpi` are always printed; `icmsExtra` holds the rows
 * of FCP/DIFAL and of the monophasic ICMS, only when the XML has a value for them; `rtc` is the
 * block "Total do IBS/CBS/IS" (values the XML lacks print "-") and `rtcMono` its monophasic row,
 * only with the `gMono` group (NT 2026.010, items 4.1 and 4.4).
 */
export interface DanfeTotals {
  products: DanfeCell[];
  note: DanfeCell;
  icmsIpi: DanfeCell[];
  icmsExtra: DanfeCell[][];
  rtc: DanfeCell[];
  rtcMono: DanfeCell[] | null;
}

/** One printed pair of a tax column: "IBS UF" and "0,10%". */
export type DanfeTaxPair = [string, string];

export interface DanfeItem {
  code: string;
  description: string;
  ncm: string;
  /** The cClassTrib of the IBS/CBS (UB14), or "" when the item has no IBSCBS group. */
  cClassTrib: string;
  cst: string;
  cfop: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  total: string;
  discount: string;
  icmsBase: string;
  icmsValue: string;
  ipiValue: string;
  icmsRate: string;
  ipiRate: string;
  /** Lines of the "BASES DE CÁLCULO" column: ICMS, IBS/CBS, IS, IPI. */
  bases: DanfeTaxPair[][];
  /** Lines of the "ALÍQUOTAS" column, two pairs a line, as in the NT 2026.010 model. */
  rates: DanfeTaxPair[][];
  /** Lines of the "VALOR DOS TRIBUTOS" column, in the same order as `rates`. */
  values: DanfeTaxPair[][];
}

export type Node = Record<string, unknown>;

const ARRAY_TAGS = new Set(['det', 'detPag', 'dup', 'vol', 'NFref', 'obsCont']);

export const nfeXmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  removeNSPrefix: true,
  isArray: (name) => ARRAY_TAGS.has(name),
});

export const node = (value: unknown): Node =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Node)
    : {};

export const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

export const list = (value: unknown): Node[] =>
  Array.isArray(value) ? value.map(node) : value ? [node(value)] : [];

/** `12345.5` as `12.345,50` (no currency sign: the DANFE columns say "R$" once). */
export function formatDecimal(value: string | undefined, places = 2): string {
  const number = Number(value);
  if (!value || !Number.isFinite(number)) return DASH;
  return number.toLocaleString('pt-BR', {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  });
}

/** The access key in blocks of four digits. */
export function formatAccessKey(key: string): string {
  return key.replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ');
}

/** `10` as `000.000.010`. */
export function formatNumber(value: string): string {
  const padded = value.replace(/\D/g, '').padStart(9, '0');
  return padded.replace(/^(\d{3})(\d{3})(\d{3}).*$/, '$1.$2.$3');
}

/** An ISO date-time as written by the issuer (its own offset): `DD/MM/AAAA` and `HH:MM:SS`. */
export function splitDateTime(value: string): { date: string; time: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2}))?/.exec(value);
  if (!match) return { date: DASH, time: DASH };
  return {
    date: `${match[3]}/${match[2]}/${match[1]}`,
    time: match[4] ?? DASH,
  };
}

const PAYMENT_METHODS: Record<string, string> = {
  '01': 'Dinheiro',
  '02': 'Cheque',
  '03': 'Cartão de crédito',
  '04': 'Cartão de débito',
  '05': 'Crédito loja',
  '10': 'Vale alimentação',
  '11': 'Vale refeição',
  '12': 'Vale presente',
  '13': 'Vale combustível',
  '15': 'Boleto bancário',
  '16': 'Depósito bancário',
  '17': 'Pagamento instantâneo (PIX)',
  '18': 'Transferência bancária, carteira digital',
  '19': 'Programa de fidelidade, cashback',
  '90': 'Sem pagamento',
  '99': 'Outros',
};

const FREIGHT: Record<string, string> = {
  '0': '0 - Contratação do frete por conta do remetente (CIF)',
  '1': '1 - Contratação do frete por conta do destinatário (FOB)',
  '2': '2 - Contratação do frete por conta de terceiros',
  '3': '3 - Transporte próprio por conta do remetente',
  '4': '4 - Transporte próprio por conta do destinatário',
  '9': '9 - Sem ocorrência de transporte',
};

function addressOf(ender: Node): string[] {
  const street = [text(ender.xLgr), text(ender.nro), text(ender.xCpl)]
    .filter(Boolean)
    .join(', ');
  const place = [text(ender.xBairro), text(ender.xMun), text(ender.UF)]
    .filter(Boolean)
    .join(' - ');
  return [street, place, formatCep(text(ender.CEP))].filter(
    (line) => line !== '' && line !== DASH,
  );
}

/** A value the XML may lack: formatted when present, "-" otherwise (nothing is inferred). */
const present = (value: unknown, places = 2): string =>
  text(value) ? formatDecimal(text(value), places) : DASH;

/** A rate in percent, or "-" when the XML lacks it. */
const percent = (value: unknown): string =>
  text(value) ? `${formatDecimal(text(value))}%` : DASH;

/**
 * The rate the DANFE prints for an IBS UF, IBS Municipal or CBS group: the effective one
 * (`gRed/pAliqEfet`) when the group has `gRed` (rate reduction or government purchase), the
 * current one otherwise (NT 2026.010, item 4.3).
 */
const rtcRate = (group: Node, field: string): string => {
  const reduced = node(group.gRed);
  return percent(text(reduced.pAliqEfet) || text(group[field]));
};

function itemOf(det: Node): DanfeItem {
  const prod = node(det.prod);
  const imposto = node(det.imposto);
  // ICMS holds one group (ICMSSN102, ICMS00...): whichever it is, its fields are read by name.
  const icms = node(Object.values(node(imposto.ICMS))[0]);
  const ipi = node(node(imposto.IPI).IPITrib);
  const cst = `${text(icms.orig)}${text(icms.CSOSN) || text(icms.CST)}`;
  const info = text(det.infAdProd);
  const ibsCbs = node(imposto.IBSCBS);
  const g = node(ibsCbs.gIBSCBS);
  const ibsUf = node(g.gIBSUF);
  const ibsMun = node(g.gIBSMun);
  const cbs = node(g.gCBS);
  const is = node(imposto.IS);
  const icmsBase = formatDecimal(text(icms.vBC) || '0');
  const icmsValue = formatDecimal(text(icms.vICMS) || '0');
  const ipiValue = formatDecimal(text(ipi.vIPI) || '0');
  const icmsRate = formatDecimal(text(icms.pICMS) || '0');
  const ipiRate = formatDecimal(text(ipi.pIPI) || '0');
  return {
    code: dash(text(prod.cProd)),
    description: info ? `${text(prod.xProd)}\n${info}` : dash(text(prod.xProd)),
    ncm: dash(text(prod.NCM)),
    cClassTrib: text(ibsCbs.cClassTrib),
    cst: dash(cst),
    cfop: dash(text(prod.CFOP)),
    unit: dash(text(prod.uCom)),
    quantity: formatDecimal(text(prod.qCom), 4),
    unitPrice: formatDecimal(text(prod.vUnCom), 4),
    total: formatDecimal(text(prod.vProd)),
    discount: formatDecimal(text(prod.vDesc) || '0'),
    icmsBase,
    icmsValue,
    ipiValue,
    icmsRate,
    ipiRate,
    bases: [
      [['ICMS', icmsBase]],
      [['IBS / CBS', present(g.vBC)]],
      [['IS', present(is.vBCIS)]],
      [['IPI', formatDecimal(text(ipi.vBC) || '0')]],
    ],
    rates: [
      [
        ['ICMS', `${icmsRate}%`],
        ['CBS', rtcRate(cbs, 'pCBS')],
      ],
      [
        ['IBS UF', rtcRate(ibsUf, 'pIBSUF')],
        ['IPI', `${ipiRate}%`],
      ],
      [
        ['IBS MUN', rtcRate(ibsMun, 'pIBSMun')],
        ['IS', percent(is.pIS)],
      ],
    ],
    values: [
      [
        ['ICMS', icmsValue],
        ['CBS', present(cbs.vCBS)],
      ],
      [
        ['IBS UF', present(ibsUf.vIBSUF)],
        ['IPI', ipiValue],
      ],
      [
        ['IBS MUN', present(ibsMun.vIBSMun)],
        ['IS', present(is.vIS)],
      ],
    ],
  };
}

const CRT: Record<string, string> = {
  '1': '1 - SIMPLES NACIONAL',
  '2': '2 - SIMPLES NACIONAL - EXCESSO DE SUBLIMITE DE RECEITA BRUTA',
  '3': '3 - REGIME NORMAL',
  '4': '4 - SIMPLES NACIONAL - MICROEMPREENDEDOR INDIVIDUAL (MEI)',
};

function emitterOf(emit: Node): DanfeView['emitter'] {
  const ender = node(emit.enderEmit);
  const lines = addressOf(ender);
  const phone = formatPhone(text(ender.fone));
  if (phone !== DASH) lines.push(`Fone: ${phone}`);
  return {
    name: dash(text(emit.xNome)),
    addressLines: lines,
    ie: dash(text(emit.IE)),
    ieSt: dash(text(emit.IEST)),
    taxId: formatTaxId(text(emit.CNPJ) || text(emit.CPF)),
    crt: CRT[text(emit.CRT)] ?? dash(text(emit.CRT)),
  };
}

function recipientOf(
  dest: Node,
  issued: { date: string },
  exit: { date: string; time: string },
): DanfeView['recipient'] {
  const ender = node(dest.enderDest);
  const street = [text(ender.xLgr), text(ender.nro), text(ender.xCpl)]
    .filter(Boolean)
    .join(', ');
  return {
    name: dash(text(dest.xNome)),
    taxId: formatTaxId(
      text(dest.CNPJ) || text(dest.CPF) || text(dest.idEstrangeiro),
    ),
    district: dash(text(ender.xBairro)),
    zip: formatCep(text(ender.CEP)),
    address: dash(street),
    city: dash(text(ender.xMun)),
    phone: formatPhone(text(ender.fone)),
    state: dash(text(ender.UF)),
    ie: dash(text(dest.IE)),
    issueDate: issued.date,
    exitDate: exit.date,
    exitTime: exit.time,
  };
}

function transportOf(transp: Node): DanfeView['transport'] {
  const transporter = node(transp.transporta);
  const volumes = list(transp.vol);
  const rows: DanfeView['transport'] = [
    {
      label: 'FRETE',
      value: FREIGHT[text(transp.modFrete)] ?? dash(text(transp.modFrete)),
    },
  ];
  if (text(transporter.xNome))
    rows.push(
      { label: 'TRANSPORTADOR', value: text(transporter.xNome) },
      {
        label: 'CNPJ/CPF',
        value: formatTaxId(text(transporter.CNPJ) || text(transporter.CPF)),
      },
    );
  if (volumes.length > 0)
    rows.push({
      label: 'VOLUMES',
      value: volumes
        .map((volume) =>
          [
            text(volume.qVol),
            text(volume.esp),
            text(volume.pesoB) ? `bruto ${text(volume.pesoB)} kg` : '',
          ]
            .filter(Boolean)
            .join(' '),
        )
        .join('; '),
    });
  return rows;
}

const PRODUCT_FIELDS: Array<[string, string]> = [
  ['VALOR TOTAL DOS PRODUTOS', 'vProd'],
  ['VALOR DO FRETE', 'vFrete'],
  ['VALOR DO SEGURO', 'vSeg'],
  ['DESCONTO', 'vDesc'],
  ['OUTRAS DESPESAS ACESSÓRIAS', 'vOutro'],
];

const ICMS_IPI_FIELDS: Array<[string, string]> = [
  ['BASE DE CÁLCULO DO ICMS', 'vBC'],
  ['VALOR DO ICMS', 'vICMS'],
  ['BASE DE CÁLCULO DO ICMS ST', 'vBCST'],
  ['VALOR DO ICMS ST', 'vST'],
  ['VALOR DO IPI', 'vIPI'],
];

/** The optional rows of the ICMS block (NT 2026.010, item 4.4): printed when one value is not zero. */
const ICMS_EXTRA_ROWS: Array<Array<[string, string]>> = [
  [
    ['VALOR DO FCP', 'vFCP'],
    ['VALOR DO FCP RETIDO POR ST', 'vFCPST'],
    ['VALOR DO DIFAL NA UF DE DESTINO', 'vICMSUFDest'],
    ['VALOR DO FCP NA UF DE DESTINO', 'vFCPUFDest'],
  ],
  [
    ['BC DO ICMS MONOFÁSICO', 'qBCMono'],
    ['VALOR DO ICMS MONOFÁSICO', 'vICMSMono'],
    ['BC DO ICMS MONOFÁSICO POR RETENÇÃO', 'qBCMonoReten'],
    ['VALOR DO ICMS MONOFÁSICO POR RETENÇÃO', 'vICMSMonoReten'],
  ],
];

const nonZero = (value: unknown): boolean => Number(text(value)) !== 0;

function totalsOf(total: Node): DanfeTotals {
  const icmsTot = node(total.ICMSTot);
  const ibsCbsTot = node(total.IBSCBSTot);
  const gIbs = node(ibsCbsTot.gIBS);
  const mono = node(ibsCbsTot.gMono);
  const money = (field: string) => formatDecimal(text(icmsTot[field]) || '0');
  const cells = (fields: Array<[string, string]>, source: Node) =>
    fields.map(([label, field]) => ({ label, value: present(source[field]) }));
  return {
    products: PRODUCT_FIELDS.map(([label, field]) => ({
      label,
      value: money(field),
    })),
    note: { label: 'VALOR TOTAL DA NOTA', value: money('vNF') },
    icmsIpi: ICMS_IPI_FIELDS.map(([label, field]) => ({
      label,
      value: money(field),
    })),
    icmsExtra: ICMS_EXTRA_ROWS.filter((fields) =>
      fields.some(([, field]) => nonZero(icmsTot[field])),
    ).map((fields) => cells(fields, icmsTot)),
    rtc: [
      { label: 'VALOR DA CBS', value: present(node(ibsCbsTot.gCBS).vCBS) },
      { label: 'VALOR DO IBS UF', value: present(node(gIbs.gIBSUF).vIBSUF) },
      {
        label: 'VALOR DO IBS MUNICÍPIO',
        value: present(node(gIbs.gIBSMun).vIBSMun),
      },
      {
        label: 'VALOR DO IMPOSTO SELETIVO',
        value: present(node(total.ISTot).vIS),
      },
    ],
    rtcMono: ibsCbsTot.gMono
      ? cells(
          [
            ['VALOR DO IBS MONOFÁSICO', 'vIBSMono'],
            ['VALOR DA CBS MONOFÁSICA', 'vCBSMono'],
            ['VALOR DO IBS MONOFÁSICO POR RETENÇÃO', 'vIBSMonoReten'],
            ['VALOR DA CBS MONOFÁSICA POR RETENÇÃO', 'vCBSMonoReten'],
          ],
          mono,
        )
      : null,
  };
}

/**
 * Reads the `nfeProc` (or a bare `NFe`) and returns what the DANFE prints. Pure: no I/O and no
 * rendering, so the formatting is tested without a PDF.
 */
/** The notice of a note issued in the SVC (`tpEmis` 6 = SVC-AN, 7 = SVC-RS), from `dhCont` and `xJust`. */
function contingencyOf(ide: Record<string, unknown>): string | null {
  const tpEmis = text(ide.tpEmis);
  if (tpEmis !== '6' && tpEmis !== '7') return null;
  const since = splitDateTime(text(ide.dhCont));
  const reason = text(ide.xJust);
  return [
    `EMITIDA EM CONTINGÊNCIA SVC-${tpEmis === '6' ? 'AN' : 'RS'}`,
    since.date !== DASH ? ` em ${since.date} ${since.time}` : '',
    '.',
    reason ? ` Motivo: ${reason}` : '',
  ].join('');
}

export function toDanfeView(nfeProcXml: string): DanfeView {
  const tree = node(nfeXmlParser.parse(nfeProcXml));
  const proc = node(tree.nfeProc);
  const inf = node(node(proc.NFe ?? tree.NFe).infNFe);
  if (!inf.ide) throw new Error('The XML is not an NF-e');
  const ide = node(inf.ide);
  const totalGroup = node(inf.total);
  const total = node(totalGroup.ICMSTot);
  const infProt = node(node(proc.protNFe).infProt);

  const key =
    text(infProt.chNFe) || text(inf['@_Id']).replace(/^NFe/, '') || '';
  const issued = splitDateTime(text(ide.dhEmi));
  const exit = splitDateTime(text(ide.dhSaiEnt));
  const received = splitDateTime(text(infProt.dhRecbto));
  const adicional = node(inf.infAdic);
  const money = (field: string) => formatDecimal(text(total[field]) || '0');

  return {
    accessKey: key,
    accessKeyFormatted: formatAccessKey(key),
    number: formatNumber(text(ide.nNF)),
    series: dash(text(ide.serie)),
    direction: dash(text(ide.tpNF)),
    homologation: (text(infProt.tpAmb) || text(ide.tpAmb)) === '2',
    natOp: dash(text(ide.natOp)),
    protocol: text(infProt.nProt)
      ? `${text(infProt.nProt)} - ${received.date} ${received.time}`
      : DASH,
    emitter: emitterOf(node(inf.emit)),
    recipient: recipientOf(node(inf.dest), issued, exit),
    issuedAt: `${issued.date} ${issued.time}`,
    totalValue: money('vNF'),
    payments: list(node(inf.pag).detPag).map((payment) => ({
      method: PAYMENT_METHODS[text(payment.tPag)] ?? dash(text(payment.tPag)),
      value: formatDecimal(text(payment.vPag)),
    })),
    installments: list(node(inf.cobr).dup).map((dup) => ({
      number: text(dup.nDup) || DASH,
      dueDate: text(dup.dVenc)
        ? text(dup.dVenc).split('-').reverse().join('/')
        : DASH,
      value: formatDecimal(text(dup.vDup)),
    })),
    totals: totalsOf(totalGroup),
    transport: transportOf(node(inf.transp)),
    items: list(inf.det).map(itemOf),
    contingency: contingencyOf(ide),
    additionalInfo: [text(adicional.infCpl), text(adicional.infAdFisco)]
      .filter(Boolean)
      .join('\n'),
  };
}
