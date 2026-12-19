import { gunzipSync } from 'node:zlib';
import { XMLParser } from 'fast-xml-parser';
import type { AuthorityEndpoint } from '@/modules/fiscal-core/domain/ports/authority.port';
import type { LoadedCertificate } from '@/modules/fiscal-core/domain/ports/xml.port';
import { WSDL_NAMESPACE } from './endpoints';
import type { SefazSoapClient } from './soap-client';

/**
 * "Distribuição de DF-e de interesse" (`NFeDistribuicaoDFe`, layout distDFeInt 1.01) of the Ambiente
 * Nacional: the NF-e issued against a CNPJ, as a summary (`resNFe`) until the recipient registers a
 * manifestação, then as the full `procNFe`; plus the events of those notes (a cancellation, above
 * all). Asked by NSU (`distNSU/ultNSU`, from the last one we saw) or by access key (`consChNFe`).
 *
 * The recipient's "Ciência da Operação" (210210) goes to the RecepcaoEvento of the Ambiente
 * Nacional (`cOrgao` 91), not to the SEFAZ of the issuer's UF.
 *
 * Sources (2026-12-17): NT 2014.002 (distribuição de DF-e), NT 2020.001 (manifestação do
 * destinatário) and sped-nfe `storage/wsnfe_4.00_mod55.xml` (rows of the AN). Not yet proven against
 * the live services: run the homologação roteiro before enabling it in production.
 */
const NFE_NS = 'http://www.portalfiscal.inf.br/nfe';
const DISTRIBUTION_ACTION = `${WSDL_NAMESPACE}/NFeDistribuicaoDFe/nfeDistDFeInteresse`;
const EVENT_ACTION = `${WSDL_NAMESPACE}/NFeRecepcaoEvento4/nfeRecepcaoEvento`;

export const DISTRIBUTION_ENDPOINTS: Record<1 | 2, AuthorityEndpoint> = {
  1: {
    authority: 'AN',
    url: 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
    soapAction: DISTRIBUTION_ACTION,
    version: '1.00',
  },
  2: {
    authority: 'AN',
    url: 'https://hom1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
    soapAction: DISTRIBUTION_ACTION,
    version: '1.00',
  },
};

export const NATIONAL_EVENT_ENDPOINTS: Record<1 | 2, AuthorityEndpoint> = {
  1: {
    authority: 'AN',
    url: 'https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
    soapAction: EVENT_ACTION,
    version: '1.00',
  },
  2: {
    authority: 'AN',
    url: 'https://hom1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
    soapAction: EVENT_ACTION,
    version: '1.00',
  },
};

/** The biggest NF-e we accept once unzipped: a note with hundreds of items stays far below it. */
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
/** The SEFAZ answers at most 50 documents; more is not an answer we understand. */
const MAX_DOCUMENTS = 50;

export interface DistributionQuery {
  tpAmb: 1 | 2;
  /** IBGE code of the UF of the company that asks. */
  cUFAutor: string;
  /** The company's CNPJ, digits only. */
  cnpj: string;
}

/** NSU: 15 digits, zero-padded. */
export function padNsu(nsu: string): string {
  return nsu.replace(/\D/g, '').padStart(15, '0').slice(-15);
}

function head(query: DistributionQuery): string {
  return (
    `<distDFeInt xmlns="${NFE_NS}" versao="1.01">` +
    `<tpAmb>${query.tpAmb}</tpAmb><cUFAutor>${query.cUFAutor}</cUFAutor>` +
    `<CNPJ>${query.cnpj}</CNPJ>`
  );
}

export function distNsuXml(query: DistributionQuery, ultNsu: string): string {
  return `${head(query)}<distNSU><ultNSU>${padNsu(ultNsu)}</ultNSU></distNSU></distDFeInt>`;
}

/** One NSU (`consNSU`): to read again a document whose NSU the reading passed without keeping it. */
export function consNsuXml(query: DistributionQuery, nsu: string): string {
  return `${head(query)}<consNSU><NSU>${padNsu(nsu)}</NSU></consNSU></distDFeInt>`;
}

export function consChNFeXml(
  query: DistributionQuery,
  accessKey: string,
): string {
  return `${head(query)}<consChNFe><chNFe>${accessKey}</chNFe></consChNFe></distDFeInt>`;
}

/** What the summary of a note says, from a `resNFe` or from the `procNFe` itself. */
export interface NoteSummary {
  accessKey: string;
  /** CNPJ or CPF of the issuer (the supplier), digits only. */
  issuerTaxId: string;
  issuerName: string;
  issuerStateRegistration?: string;
  /** `dhEmi` as written, with its offset. */
  issuedAt: string;
  /** `tpNF`: 0 entrada, 1 saída (from the issuer's side). */
  operationType: '0' | '1';
  /** `vNF`, decimal text with a dot. */
  totalAmount: string;
  protocol?: string;
  status: 'authorized' | 'denied' | 'cancelled';
}

export type DistributionDocument =
  | { nsu: string; kind: 'summary'; summary: NoteSummary }
  | { nsu: string; kind: 'full'; summary: NoteSummary; xml: string }
  /** An event of a note: every one is kept; a cancellation (110111) also changes the note. */
  | ({ nsu: string; kind: 'event'; xml: string } & ReceivedEvent)
  /** A document we do not read (a CT-e event, a broken zip): its NSU still moves on. */
  | { nsu: string; kind: 'ignored'; reason: string };

export type DistributionAnswer =
  /** cStat 138: documents found. */
  | {
      kind: 'documents';
      ultNsu: string;
      maxNsu: string;
      documents: DistributionDocument[];
    }
  /** cStat 137: nothing new; the SEFAZ asks for one hour before the next query. */
  | { kind: 'empty'; ultNsu: string; maxNsu: string }
  /** cStat 656: "consumo indevido", too many queries; one hour before the next. */
  | { kind: 'throttled'; reason: string }
  /** Any other cStat: the SEFAZ's own reason. */
  | { kind: 'rejected'; cStat: string; reason: string }
  /** No answer, or one we do not understand. */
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

/** A DOCTYPE could declare entities: no NF-e has one, so a document with it is not read. */
function hasDoctype(xml: string): boolean {
  return /<!DOCTYPE|<!ENTITY/i.test(xml);
}

function parse(xml: string): Tree | undefined {
  if (hasDoctype(xml)) return undefined;
  try {
    return asTree(parser.parse(xml));
  } catch {
    return undefined;
  }
}

/** Finds `key` in the tree, even under a wrapper the SOAP unwrapping left. */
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

/** `docZip`: base64 of a gzip. `undefined` when it is not one, or it unzips past the limit. */
export function decodeDocZip(base64: string): string | undefined {
  const compact = base64.replace(/\s+/g, '');
  if (compact === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact))
    return undefined;
  try {
    const xml = gunzipSync(Buffer.from(compact, 'base64'), {
      maxOutputLength: MAX_DOCUMENT_BYTES,
    }).toString('utf8');
    return hasDoctype(xml) ? undefined : xml;
  } catch {
    return undefined;
  }
}

const KEY_PATTERN = /^\d{44}$/;

function situation(cSitNFe: string | undefined): NoteSummary['status'] {
  if (cSitNFe === '2') return 'denied';
  if (cSitNFe === '3') return 'cancelled';
  return 'authorized';
}

function operationType(value: string | undefined): '0' | '1' {
  return value === '0' ? '0' : '1';
}

/** Reads a `resNFe` (schema resNFe_v1.01). */
export function readResNFe(xml: string): NoteSummary | undefined {
  const res = findKey(parse(xml), 'resNFe');
  if (!res) return undefined;
  const accessKey = digits(res.chNFe);
  const issuerTaxId = digits(res.CNPJ) || digits(res.CPF);
  if (!KEY_PATTERN.test(accessKey) || issuerTaxId === '') return undefined;
  return {
    accessKey,
    issuerTaxId,
    issuerName: (text(res.xNome) ?? '').trim().slice(0, 200),
    issuerStateRegistration: digits(res.IE) || undefined,
    issuedAt: text(res.dhEmi) ?? '',
    operationType: operationType(text(res.tpNF)),
    totalAmount: text(res.vNF) ?? '0',
    protocol: digits(res.nProt) || undefined,
    status: situation(text(res.cSitNFe)),
  };
}

/** The summary of a full `nfeProc` (schema procNFe_v4.00): issuer, date, total, protocol. */
export function summaryOfProcNFe(xml: string): NoteSummary | undefined {
  const tree = parse(xml);
  const inf = findKey(tree, 'infNFe');
  if (!inf) return undefined;
  const infProt = findKey(tree, 'infProt');
  const emit = asTree(inf.emit);
  const ide = asTree(inf.ide);
  const total = asTree(asTree(inf.total)?.ICMSTot);
  const idKey = (text(inf['@_Id']) ?? '').replace(/^NFe/, '');
  const accessKey = digits(infProt?.chNFe) || idKey;
  const issuerTaxId = digits(emit?.CNPJ) || digits(emit?.CPF);
  if (!KEY_PATTERN.test(accessKey) || issuerTaxId === '') return undefined;
  const cStat = text(infProt?.cStat);
  return {
    accessKey,
    issuerTaxId,
    issuerName: (text(emit?.xNome) ?? '').trim().slice(0, 200),
    issuerStateRegistration: digits(emit?.IE) || undefined,
    issuedAt: text(ide?.dhEmi) ?? '',
    operationType: operationType(text(ide?.tpNF)),
    totalAmount: text(total?.vNF) ?? '0',
    protocol: digits(infProt?.nProt) || undefined,
    status:
      cStat === '110' || cStat === '301' || cStat === '302'
        ? 'denied'
        : 'authorized',
  };
}

/** What an event of a note says, from its summary (`resEvento`) or the full `procEventoNFe`. */
export interface ReceivedEvent {
  accessKey: string;
  /** `tpEvento`, six digits (110111 cancelamento, 110110 carta de correção...). */
  eventType: string;
  /** `nSeqEvento`: 1 for most; the correction letters count up. */
  sequence: number;
  /** `dhEvento` as written, with its offset. */
  occurredAt: string;
  /** `dhRecbto` (summary) or `dhRegEvento` (full): when the authority registered it. */
  registeredAt?: string;
  /** CNPJ or CPF of who sent it (the supplier, the recipient, a carrier), digits only. */
  authorTaxId?: string;
  /** `cOrgao`: 91 is the Ambiente Nacional, otherwise the IBGE code of the UF. */
  authorOrgan?: string;
  /** `xEvento` or `descEvento`, as the authority names it. */
  description: string;
  /** The text of a correction letter or the reason of a cancellation, when there is one. */
  detail?: string;
  protocol?: string;
  /** `procEventoNFe`: the signed event with its registration, not only the summary. */
  full: boolean;
}

const clip = (value: string | undefined, max: number) => {
  const trimmed = (value ?? '').replace(/\s+/g, ' ').trim();
  return trimmed === '' ? undefined : trimmed.slice(0, max);
};

/** `resEvento` or `procEventoNFe`: who sent which event, when, and what it says. */
export function readEvent(xml: string): ReceivedEvent | undefined {
  const tree = parse(xml);
  const summary = findKey(tree, 'resEvento');
  const proc = summary ? undefined : findKey(tree, 'procEventoNFe');
  const node = summary ?? asTree(asTree(proc?.evento)?.infEvento);
  if (!node) return undefined;
  const accessKey = digits(node.chNFe);
  const eventType = digits(node.tpEvento);
  if (!KEY_PATTERN.test(accessKey) || !/^\d{6}$/.test(eventType))
    return undefined;
  const sequence = Number(digits(node.nSeqEvento) || '1');
  const detailNode = asTree(node.detEvento);
  const registration = asTree(asTree(proc?.retEvento)?.infEvento);
  return {
    accessKey,
    eventType,
    sequence: sequence >= 1 && sequence <= 99 ? sequence : 1,
    occurredAt: text(node.dhEvento) ?? '',
    registeredAt: text(summary ? node.dhRecbto : registration?.dhRegEvento),
    authorTaxId: digits(node.CNPJ) || digits(node.CPF) || undefined,
    authorOrgan: digits(node.cOrgao) || undefined,
    description:
      clip(text(summary ? node.xEvento : detailNode?.descEvento), 120) ??
      eventType,
    detail: clip(text(detailNode?.xCorrecao) ?? text(detailNode?.xJust), 1000),
    protocol: digits(summary ? node.nProt : registration?.nProt) || undefined,
    full: !summary,
  };
}

function readDocument(entry: unknown): DistributionDocument | undefined {
  const tree = asTree(entry);
  const nsu = digits(tree?.['@_NSU']);
  if (!tree || nsu === '') return undefined;
  const schema = text(tree['@_schema']) ?? '';
  const xml = decodeDocZip(text(tree) ?? '');
  if (!xml) return { nsu, kind: 'ignored', reason: 'unreadable' };
  if (schema.startsWith('resNFe')) {
    const summary = readResNFe(xml);
    return summary
      ? { nsu, kind: 'summary', summary }
      : { nsu, kind: 'ignored', reason: 'unreadable' };
  }
  if (schema.startsWith('procNFe')) {
    const summary = summaryOfProcNFe(xml);
    return summary
      ? { nsu, kind: 'full', summary, xml }
      : { nsu, kind: 'ignored', reason: 'unreadable' };
  }
  if (schema.startsWith('resEvento') || schema.startsWith('procEventoNFe')) {
    const event = readEvent(xml);
    return event
      ? { nsu, kind: 'event', xml, ...event }
      : { nsu, kind: 'ignored', reason: 'unreadable' };
  }
  return { nsu, kind: 'ignored', reason: 'other-schema' };
}

/** Reads `retDistDFeInt`. Never throws: an answer it does not understand is `unavailable`. */
export function parseRetDistDFeInt(answerXml: string): DistributionAnswer {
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
  const documents: DistributionDocument[] = [];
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

export type AwarenessAnswer =
  /** 135/136 registered; 573 the same event was already registered before. */
  | { kind: 'registered'; cStat: string; protocol?: string }
  | { kind: 'rejected'; cStat: string; reason: string }
  | { kind: 'unavailable' };

const REGISTERED = new Set(['135', '136', '573']);

/** Reads the `retEnvEvento` of one recipient event. */
export function parseAwarenessAnswer(answerXml: string): AwarenessAnswer {
  const ret = findKey(parse(answerXml), 'retEnvEvento');
  const lotStat = text(ret?.cStat);
  if (!ret || !lotStat) return { kind: 'unavailable' };
  if (lotStat !== '128')
    return {
      kind: 'rejected',
      cStat: lotStat,
      reason: (text(ret.xMotivo) ?? '').trim().slice(0, 300),
    };
  const info = asTree(asTree(ret.retEvento)?.infEvento);
  const cStat = text(info?.cStat);
  if (!info || !cStat) return { kind: 'unavailable' };
  if (!REGISTERED.has(cStat))
    return {
      kind: 'rejected',
      cStat,
      reason: (text(info.xMotivo) ?? '').trim().slice(0, 300),
    };
  return {
    kind: 'registered',
    cStat,
    protocol: digits(info.nProt) || undefined,
  };
}

/** What is logged: never the CNPJ, a key or the body, only what says why. */
export interface DistributionLogEntry {
  authority: 'AN';
  service: 'NFeDistribuicaoDFe' | 'NFeRecepcaoEvento4';
  kind: string;
  cStat?: string;
  documents?: number;
}

const stdoutLog = (entry: DistributionLogEntry) =>
  process.stdout.write(`${JSON.stringify(entry)}\n`);

/** Talks to the Ambiente Nacional with the A1 certificate of the company that receives the notes. */
export class SefazDistributionClient {
  constructor(
    private readonly soap: Pick<SefazSoapClient, 'call'>,
    private readonly timeoutMs: number,
    private readonly log: (entry: DistributionLogEntry) => void = stdoutLog,
  ) {}

  /** The next documents after `ultNsu` (`0` the first time). */
  distribute(
    query: DistributionQuery,
    ultNsu: string,
    certificate: LoadedCertificate,
  ): Promise<DistributionAnswer> {
    return this.ask(query, distNsuXml(query, ultNsu), certificate);
  }

  /** One note by its key: after the ciência, this brings the full `procNFe`. */
  consultKey(
    query: DistributionQuery,
    accessKey: string,
    certificate: LoadedCertificate,
  ): Promise<DistributionAnswer> {
    if (!KEY_PATTERN.test(accessKey))
      return Promise.resolve({ kind: 'unavailable' });
    return this.ask(query, consChNFeXml(query, accessKey), certificate);
  }

  /** One NSU by its number; shares the limit of 20 queries per hour with the query by key. */
  consultNsu(
    query: DistributionQuery,
    nsu: string,
    certificate: LoadedCertificate,
  ): Promise<DistributionAnswer> {
    if (!/^\d{1,15}$/.test(nsu))
      return Promise.resolve({ kind: 'unavailable' });
    return this.ask(query, consNsuXml(query, nsu), certificate);
  }

  /** Sends a signed `envEvento` of the recipient (the ciência) to the Ambiente Nacional. */
  async sendAwareness(
    tpAmb: 1 | 2,
    signedXml: string,
    certificate: LoadedCertificate,
  ): Promise<AwarenessAnswer> {
    const result = await this.soap.call({
      endpoint: NATIONAL_EVENT_ENDPOINTS[tpAmb],
      bodyXml: signedXml,
      certificate,
      timeoutMs: this.timeoutMs,
    });
    if (result.kind !== 'ok') return { kind: 'unavailable' };
    const answer = parseAwarenessAnswer(result.bodyXml);
    this.log({
      authority: 'AN',
      service: 'NFeRecepcaoEvento4',
      kind: answer.kind,
      cStat: answer.kind === 'unavailable' ? undefined : answer.cStat,
    });
    return answer;
  }

  private async ask(
    query: DistributionQuery,
    bodyXml: string,
    certificate: LoadedCertificate,
  ): Promise<DistributionAnswer> {
    if (!/^\d{14}$/.test(query.cnpj) || !/^\d{2}$/.test(query.cUFAutor))
      return { kind: 'unavailable' };
    const result = await this.soap.call({
      endpoint: DISTRIBUTION_ENDPOINTS[query.tpAmb],
      bodyXml,
      certificate,
      timeoutMs: this.timeoutMs,
      wrapInMethod: true,
    });
    if (result.kind !== 'ok') return { kind: 'unavailable' };
    const answer = parseRetDistDFeInt(result.bodyXml);
    this.log({
      authority: 'AN',
      service: 'NFeDistribuicaoDFe',
      kind: answer.kind,
      cStat: answer.kind === 'rejected' ? answer.cStat : undefined,
      documents:
        answer.kind === 'documents' ? answer.documents.length : undefined,
    });
    return answer;
  }
}
