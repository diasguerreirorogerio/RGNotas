import { Agent, type Dispatcher } from 'undici';
import { sefazAgentOptions } from '@/infra/external/nfe/sefaz/soap-client';
import type { IssnetSigningKey } from './issnet-signer';

/** Namespace of the DPS, of the messages and of the web service operations (manual v1.01). */
export const NFSE_NS = 'http://www.sped.fazenda.gov.br/nfse';
const SOAP11_ENVELOPE = 'http://schemas.xmlsoap.org/soap/envelope/';
const LAYOUT_VERSION = '1.01';

export type IssnetOperation = 'GerarNfse' | 'CancelarNfse' | 'ConsultarNfseDps';

/** Fixed header of every call: the layout version of the data area. */
export const ISSNET_HEADER = `<cabecalho versao="${LAYOUT_VERSION}" xmlns="${NFSE_NS}"><versaoDados>${LAYOUT_VERSION}</versaoDados></cabecalho>`;

export function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function unescapeXmlText(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    )
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripDeclaration(xml: string): string {
  return xml.replace(/^\s*<\?xml[^?]*\?>\s*/, '');
}

/**
 * SOAP 1.1, document/literal wrapped. `nfseCabecMsg` and `nfseDadosMsg` are `xsd:string` in the
 * WSDL, so the two XML documents go as escaped text, not as child elements (a nested document
 * is answered with E183 "cabeçalho fora do padrão").
 */
export function buildIssnetEnvelope(
  operation: IssnetOperation,
  dataXml: string,
): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    `<soapenv:Envelope xmlns:soapenv="${SOAP11_ENVELOPE}" xmlns:nfse="${NFSE_NS}">` +
    `<soapenv:Body><nfse:${operation}>` +
    `<nfseCabecMsg>${escapeXmlText(ISSNET_HEADER)}</nfseCabecMsg>` +
    `<nfseDadosMsg>${escapeXmlText(stripDeclaration(dataXml))}</nfseDadosMsg>` +
    `</nfse:${operation}></soapenv:Body></soapenv:Envelope>`
  );
}

/** The ASMX default: the operation's namespace, a slash and the operation. */
export function issnetSoapAction(operation: IssnetOperation): string {
  return `${NFSE_NS}/${operation}`;
}

/** Fixed patterns per operation (no RegExp built from a variable). */
const RESULT_PATTERNS: Record<IssnetOperation, RegExp> = {
  GerarNfse:
    /<(?:[\w-]+:)?GerarNfseResult\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?GerarNfseResult>/,
  CancelarNfse:
    /<(?:[\w-]+:)?CancelarNfseResult\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?CancelarNfseResult>/,
  ConsultarNfseDps:
    /<(?:[\w-]+:)?ConsultarNfseDpsResult\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?ConsultarNfseDpsResult>/,
};

/**
 * The answer document (`GerarNfseResposta`...) out of `<OperationResult>`, which carries it as
 * escaped text; an answer already sent as child elements is returned as it is.
 */
export function extractIssnetResult(
  responseXml: string,
  operation: IssnetOperation,
): string | null {
  const result = RESULT_PATTERNS[operation].exec(responseXml);
  if (!result) return null;
  const inner = result[1].trim();
  if (!inner) return null;
  const text = inner.startsWith('<![CDATA[')
    ? inner.slice(9, inner.lastIndexOf(']]>'))
    : inner.startsWith('<')
      ? inner
      : unescapeXmlText(inner);
  return stripDeclaration(text.trim());
}

export function soapFaultMessage(responseXml: string): string | null {
  if (!/<(?:[\w-]+:)?Fault\b/.test(responseXml)) return null;
  const text = /<faultstring[^>]*>([\s\S]*?)<\/faultstring>/.exec(responseXml);
  return text ? unescapeXmlText(text[1]).trim().slice(0, 300) : 'SOAP Fault';
}

export type IssnetCallResult =
  /** The web service answered: `bodyXml` is the answer document. */
  | { kind: 'ok'; bodyXml: string }
  /** The web service refused the call itself (SOAP Fault): the operation did not run. */
  | { kind: 'fault'; message: string }
  /** Nothing was sent (DNS, connection refused, TLS): safe to try again. */
  | { kind: 'unavailable'; reason: string }
  /** It may have reached the city: a timeout, a dropped connection or an unreadable answer. */
  | { kind: 'uncertain'; reason: string };

const NOT_SENT_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'CERT_HAS_EXPIRED',
  'ERR_SSL_TLSV1_ALERT_UNKNOWN_CA',
  'ERR_SSL_SSLV3_ALERT_BAD_CERTIFICATE',
]);

function errorCode(error: unknown): string | undefined {
  const e = error as { code?: unknown; cause?: unknown } | null;
  if (typeof e?.code === 'string') return e.code;
  return e?.cause ? errorCode(e.cause) : undefined;
}

export interface IssnetSoapClientOptions {
  /** Test hook: replaces the mTLS dispatcher (a MockAgent). */
  dispatcherFor?: (key: IssnetSigningKey) => Dispatcher;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;

/** mTLS SOAP 1.1 client of the ISSNet national-layout web service. Logs nothing. */
export class IssnetSoapClient {
  private readonly timeoutMs: number;

  constructor(private readonly options: IssnetSoapClientOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async call(input: {
    url: string;
    operation: IssnetOperation;
    dataXml: string;
    key: IssnetSigningKey;
  }): Promise<IssnetCallResult> {
    const url = new URL(input.url);
    let dispatcher: Dispatcher;
    let owned: Agent | undefined;
    try {
      if (this.options.dispatcherFor)
        dispatcher = this.options.dispatcherFor(input.key);
      else {
        owned = new Agent(sefazAgentOptions(input.key, this.timeoutMs));
        dispatcher = owned;
      }
    } catch {
      return { kind: 'unavailable', reason: 'tls-setup-failed' };
    }
    try {
      const response = await dispatcher.request({
        origin: url.origin,
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction: `"${issnetSoapAction(input.operation)}"`,
        },
        body: buildIssnetEnvelope(input.operation, input.dataXml),
        headersTimeout: this.timeoutMs,
        bodyTimeout: this.timeoutMs,
      });
      const text = await response.body.text();
      const fault = soapFaultMessage(text);
      if (fault) return { kind: 'fault', message: fault };
      if (response.statusCode >= 500)
        return { kind: 'uncertain', reason: `http-${response.statusCode}` };
      if (response.statusCode >= 300)
        return { kind: 'unavailable', reason: `http-${response.statusCode}` };
      const body = extractIssnetResult(text, input.operation);
      return body === null
        ? { kind: 'uncertain', reason: 'no-result' }
        : { kind: 'ok', bodyXml: body };
    } catch (error) {
      const code = errorCode(error);
      return code && NOT_SENT_CODES.has(code)
        ? { kind: 'unavailable', reason: code }
        : { kind: 'uncertain', reason: code ?? 'network' };
    } finally {
      if (owned) await owned.close().catch(() => undefined);
    }
  }
}
