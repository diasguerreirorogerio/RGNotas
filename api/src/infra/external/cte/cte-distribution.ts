import { XMLParser } from 'fast-xml-parser';
import type { AuthorityEndpoint } from '@/modules/fiscal-core/domain/ports/authority.port';
import type { LoadedCertificate } from '@/modules/fiscal-core/domain/ports/xml.port';
import {
  decodeDocZip,
  padNsu,
  type DistributionQuery,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import type { SefazSoapClient } from '@/infra/external/nfe/sefaz/soap-client';

/**
 * "Distribuição de DF-e de interesse dos atores do CT-e" (`CTeDistribuicaoDFe`, NT 2015.002, layout
 * distDFeInt 1.00) of the Ambiente Nacional: the CT-e in which the company appears (taker, sender,
 * recipient, shipper or receiver) and their events, always as the full XML (`procCTe`,
 * `procEventoCTe`), with no manifestação before. Asked only by NSU: unlike the NF-e, there is no
 * query by access key. Lots of up to 50 documents, kept by the Ambiente Nacional for about 3 months.
 *
 * Sources (2026-12-19): NT 2015.002 as summed up by Tecnospeed and Tributos.io, and the envelope
 * used by the ACBr project (method `cteDistDFeInteresse`, message `cteDadosMsg`, namespace
 * `http://www.portalfiscal.inf.br/cte`, version 1.00). Not proven against the live service: run a
 * homologação test before production.
 */
const CTE_NS = 'http://www.portalfiscal.inf.br/cte';
const ACTION =
  'http://www.portalfiscal.inf.br/cte/wsdl/CTeDistribuicaoDFe/cteDistDFeInteresse';

export const CTE_DISTRIBUTION_ENDPOINTS: Record<1 | 2, AuthorityEndpoint> = {
  1: {
    authority: 'AN',
    url: 'https://www1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx',
    soapAction: ACTION,
    version: '1.00',
  },
  2: {
    authority: 'AN',
    url: 'https://hom1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx',
    soapAction: ACTION,
    version: '1.00',
  },
};

const MAX_DOCUMENTS = 50;
const KEY_PATTERN = /^\d{44}$/;

export function cteDistNsuXml(
  query: DistributionQuery,
  ultNsu: string,
): string {
  return (
    `<distDFeInt xmlns="${CTE_NS}" versao="1.00">` +
    `<tpAmb>${query.tpAmb}</tpAmb><cUFAutor>${query.cUFAutor}</cUFAutor>` +
    `<CNPJ>${query.cnpj}</CNPJ><distNSU><ultNSU>${padNsu(ultNsu)}</ultNSU></distNSU></distDFeInt>`
  );
}

/** Who pays the freight, as `toma` says: 0 sender, 1 shipper, 2 receiver, 3 recipient, 4 someone else. */
export type FreightTakerRole =
  'sender' | 'shipper' | 'receiver' | 'recipient' | 'other';

const TAKER_ROLES: Record<string, FreightTakerRole> = {
  '0': 'sender',
  '1': 'shipper',
  '2': 'receiver',
  '3': 'recipient',
  '4': 'other',
};

export interface FreightNoteData {
  accessKey: string;
  number: string;
  series: string;
  /** CNPJ (or CPF) of the carrier that issued it, digits only. */
  issuerTaxId: string;
  issuerName: string;
  /** `dhEmi` as written, with its offset. */
  issuedAt: string;
  /** `vTPrest`, decimal text with a dot. */
  amount: string;
  takerRole: FreightTakerRole | null;
  /** CNPJ or CPF of the taker, digits only, when the XML names it. */
  takerTaxId: string | null;
  origin: string | null;
  destination: string | null;
  protocol: string | null;
}

export interface FreightEventData {
  accessKey: string;
  eventType: string;
  sequence: number;
  occurredAt: string | null;
  description: string;
  protocol: string | null;
}

export type CteDistributionDocument =
  | { nsu: string; kind: 'cte'; data: FreightNoteData; xml: string }
  | { nsu: string; kind: 'event'; data: FreightEventData; xml: string }
  /** A document we do not read (a CT-e OS, a GT-V, a broken zip): its NSU still moves on. */
  | { nsu: string; kind: 'ignored'; reason: string };

export type CteDistributionAnswer =
  | {
      kind: 'documents';
      ultNsu: string;
      maxNsu: string;
      documents: CteDistributionDocument[];
    }
  /** cStat 137: nothing new; one hour before the next query. */
  | { kind: 'empty'; ultNsu: string; maxNsu: string }
  /** cStat 656: too many queries; one hour before the next. */
  | { kind: 'throttled'; reason: string }
  | { kind: 'rejected'; cStat: string; reason: string }
  | { kind: 'unavailable' };

const parser = new XMLParser({
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  isArray: (name) => name === 'docZip',
});

type Tree = Record<string, unknown>;
const asTree = (value: unknown): Tree | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Tree)
    : undefined;
const text = (value: unknown): string | undefined => {
  if (typeof value === 'string' || typeof value === 'number')
    return String(value);
  const tree = asTree(value);
  return tree && typeof tree['#text'] === 'string' ? tree['#text'] : undefined;
};
const digits = (value: unknown): string =>
  (text(value) ?? '').replace(/\D/g, '');
const clean = (value: unknown, max: number): string | null => {
  const found = (text(value) ?? '').trim();
  return found ? found.slice(0, max) : null;
};

function parse(xml: string): Tree | undefined {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return undefined;
  try {
    return asTree(parser.parse(xml));
  } catch {
    return undefined;
  }
}

function findKey(node: unknown, key: string, depth = 0): Tree | undefined {
  const tree = asTree(node);
  if (!tree || depth > 6) return undefined;
  const direct = asTree(tree[key]);
  if (direct) return direct;
  for (const child of Object.values(tree)) {
    const found = findKey(child, key, depth + 1);
    if (found) return found;
  }
  return undefined;
}

const place = (city: unknown, uf: unknown): string | null => {
  const name = clean(city, 100);
  const state = clean(uf, 2);
  return name ? (state ? `${name}/${state}` : name) : null;
};

/** The parties' tax ids, to find who `toma` points to. */
function partyTaxId(party: Tree | undefined): string | null {
  return party ? digits(party.CNPJ) || digits(party.CPF) || null : null;
}

/** Reads a `cteProc` (procCTe 3.00 or 4.00). */
export function readProcCTe(xml: string): FreightNoteData | undefined {
  const root = parse(xml);
  const inf = findKey(root, 'infCte');
  if (!inf) return undefined;
  const prot = findKey(root, 'infProt');
  const fromId = (text(inf['@_Id']) ?? '').replace(/\D/g, '');
  const accessKey = digits(prot?.chCTe) || fromId;
  const ide = asTree(inf.ide);
  const emit = asTree(inf.emit);
  const issuerTaxId = digits(emit?.CNPJ) || digits(emit?.CPF);
  if (!KEY_PATTERN.test(accessKey) || !ide || issuerTaxId === '')
    return undefined;
  const toma3 = asTree(ide.toma3);
  const toma4 = asTree(ide.toma4);
  const code = text(toma3?.toma) ?? text(toma4?.toma);
  const takerRole = code !== undefined ? (TAKER_ROLES[code] ?? null) : null;
  const parties: Record<FreightTakerRole, Tree | undefined> = {
    sender: asTree(inf.rem),
    shipper: asTree(inf.exped),
    receiver: asTree(inf.receb),
    recipient: asTree(inf.dest),
    other: toma4,
  };
  return {
    accessKey,
    number: digits(ide.nCT),
    series: digits(ide.serie),
    issuerTaxId,
    issuerName: (text(emit?.xNome) ?? '').trim().slice(0, 200),
    issuedAt: text(ide.dhEmi) ?? '',
    amount: text(asTree(inf.vPrest)?.vTPrest) ?? '0',
    takerRole,
    takerTaxId: takerRole ? partyTaxId(parties[takerRole]) : null,
    origin: place(ide.xMunIni, ide.UFIni),
    destination: place(ide.xMunFim, ide.UFFim),
    protocol: digits(prot?.nProt) || null,
  };
}

/** Reads a `procEventoCTe`. */
export function readProcEventoCTe(xml: string): FreightEventData | undefined {
  const root = parse(xml);
  const event = findKey(asTree(root?.procEventoCTe) ?? root, 'eventoCTe');
  const inf = asTree(event?.infEvento);
  const ret = asTree(findKey(root, 'retEventoCTe')?.infEvento);
  const accessKey = digits(inf?.chCTe) || digits(ret?.chCTe);
  const eventType = digits(inf?.tpEvento) || digits(ret?.tpEvento);
  if (!KEY_PATTERN.test(accessKey) || !/^\d{6}$/.test(eventType))
    return undefined;
  const detail = asTree(inf?.detEvento);
  const group = detail
    ? Object.values(detail).map(asTree).find(Boolean)
    : undefined;
  return {
    accessKey,
    eventType,
    sequence: Number(digits(inf?.nSeqEvento) || digits(ret?.nSeqEvento) || 1),
    occurredAt: text(inf?.dhEvento) ?? text(ret?.dhRegEvento) ?? null,
    description:
      clean(group?.descEvento, 120) ?? clean(ret?.xEvento, 120) ?? eventType,
    protocol: digits(ret?.nProt) || null,
  };
}

function readDocument(entry: unknown): CteDistributionDocument | undefined {
  const tree = asTree(entry);
  const nsu = digits(tree?.['@_NSU']);
  if (!tree || nsu === '') return undefined;
  const schema = text(tree['@_schema']) ?? '';
  const xml = decodeDocZip(text(tree) ?? '');
  if (!xml) return { nsu, kind: 'ignored', reason: 'unreadable' };
  if (schema.startsWith('procCTe')) {
    const data = readProcCTe(xml);
    return data
      ? { nsu, kind: 'cte', data, xml }
      : { nsu, kind: 'ignored', reason: 'unreadable' };
  }
  if (schema.startsWith('procEventoCTe')) {
    const data = readProcEventoCTe(xml);
    return data
      ? { nsu, kind: 'event', data, xml }
      : { nsu, kind: 'ignored', reason: 'unreadable' };
  }
  return { nsu, kind: 'ignored', reason: 'other-schema' };
}

/** Reads `retDistDFeInt` of the CT-e. Never throws. */
export function parseCteRetDistDFeInt(
  answerXml: string,
): CteDistributionAnswer {
  const ret = findKey(parse(answerXml), 'retDistDFeInt');
  const cStat = text(ret?.cStat);
  if (!ret || !cStat) return { kind: 'unavailable' };
  const reason = (text(ret.xMotivo) ?? '').trim().slice(0, 300);
  if (cStat === '656') return { kind: 'throttled', reason };
  if (cStat !== '137' && cStat !== '138')
    return { kind: 'rejected', cStat, reason };
  const ultNsu = digits(ret.ultNSU);
  const maxNsu = digits(ret.maxNSU);
  if (ultNsu === '' || maxNsu === '') return { kind: 'unavailable' };
  if (cStat === '137')
    return { kind: 'empty', ultNsu: padNsu(ultNsu), maxNsu: padNsu(maxNsu) };
  const lot = asTree(ret.loteDistDFeInt);
  const entries = Array.isArray(lot?.docZip) ? lot.docZip : [];
  if (entries.length > MAX_DOCUMENTS) return { kind: 'unavailable' };
  const documents: CteDistributionDocument[] = [];
  for (const entry of entries) {
    const document = readDocument(entry);
    if (document) documents.push(document);
  }
  return {
    kind: 'documents',
    ultNsu: padNsu(ultNsu),
    maxNsu: padNsu(maxNsu),
    documents,
  };
}

/** What is logged: never the CNPJ, a key or the body. */
export interface CteDistributionLogEntry {
  authority: 'AN';
  service: 'CTeDistribuicaoDFe';
  kind: string;
  cStat?: string;
  documents?: number;
}

const stdoutLog = (entry: CteDistributionLogEntry) =>
  process.stdout.write(`${JSON.stringify(entry)}\n`);

/** Talks to the CT-e distribution of the Ambiente Nacional with the company's A1 certificate. */
export class CteDistributionClient {
  constructor(
    private readonly soap: Pick<SefazSoapClient, 'call'>,
    private readonly timeoutMs: number,
    private readonly log: (entry: CteDistributionLogEntry) => void = stdoutLog,
  ) {}

  /** The next documents after `ultNsu` (`0` the first time). */
  async distribute(
    query: DistributionQuery,
    ultNsu: string,
    certificate: LoadedCertificate,
  ): Promise<CteDistributionAnswer> {
    if (!/^\d{14}$/.test(query.cnpj) || !/^\d{2}$/.test(query.cUFAutor))
      return { kind: 'unavailable' };
    const result = await this.soap.call({
      endpoint: CTE_DISTRIBUTION_ENDPOINTS[query.tpAmb],
      bodyXml: cteDistNsuXml(query, ultNsu),
      certificate,
      timeoutMs: this.timeoutMs,
      wrapInMethod: true,
      messageElement: 'cteDadosMsg',
    });
    if (result.kind !== 'ok') return { kind: 'unavailable' };
    const answer = parseCteRetDistDFeInt(result.bodyXml);
    this.log({
      authority: 'AN',
      service: 'CTeDistribuicaoDFe',
      kind: answer.kind,
      cStat: answer.kind === 'rejected' ? answer.cStat : undefined,
      documents:
        answer.kind === 'documents' ? answer.documents.length : undefined,
    });
    return answer;
  }
}
