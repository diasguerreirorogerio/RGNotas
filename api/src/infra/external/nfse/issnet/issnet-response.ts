import { NFSE_NS, unescapeXmlText } from './issnet-soap';

export interface IssnetMessage {
  code: string;
  message: string;
  correction?: string;
}

export interface IssnetAnswer {
  /** The NFS-e (national layout) found in the answer, ready to be read and stored. */
  nfseXml?: string;
  messages: IssnetMessage[];
}

/** Code of the web service when an operation is "temporarily unavailable" (seen in 2026). */
const UNAVAILABLE_CODES = new Set(['E999']);

const MESSAGE_BLOCK =
  /<(?:[\w-]+:)?MensagemRetorno\b[^>]*>[\s\S]*?<\/(?:[\w-]+:)?MensagemRetorno>/g;

/** Fixed patterns per element (no RegExp built from a variable). */
const TAG_PATTERNS = {
  Codigo: /<(?:[\w-]+:)?Codigo\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Codigo>/,
  Mensagem: /<(?:[\w-]+:)?Mensagem\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Mensagem>/,
  Correcao: /<(?:[\w-]+:)?Correcao\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Correcao>/,
} as const;

function tagText(
  xml: string,
  tag: keyof typeof TAG_PATTERNS,
): string | undefined {
  const match = TAG_PATTERNS[tag].exec(xml);
  return match ? unescapeXmlText(match[1]).trim() : undefined;
}

/**
 * The `NFSe` element of the answer. Taken alone it would lose the namespace it inherits from the
 * answer document, so the default namespace is written on it when missing.
 */
function nfseElement(xml: string): string | undefined {
  const match = /<NFSe\b[^>]*>[\s\S]*?<\/NFSe>/.exec(xml);
  if (!match) return undefined;
  const element = match[0];
  const open = element.slice(0, element.indexOf('>') + 1);
  return /\bxmlns=/.test(open)
    ? element
    : element.replace(/^<NFSe\b/, `<NFSe xmlns="${NFSE_NS}"`);
}

/**
 * Reads an answer of the city's web service: the NFS-e when there is one, and every
 * `MensagemRetorno` (Codigo, Mensagem, Correcao). The exact answer layout was not published
 * outside the manual, so the reading looks for these elements anywhere in the document.
 */
export function parseIssnetAnswer(bodyXml: string): IssnetAnswer {
  const messages: IssnetMessage[] = [];
  const blocks = bodyXml.match(MESSAGE_BLOCK) ?? [];
  for (const block of blocks) {
    const code = tagText(block, 'Codigo') ?? '';
    const message = tagText(block, 'Mensagem') ?? '';
    const correction = tagText(block, 'Correcao');
    if (!code && !message) continue;
    messages.push({ code, message, ...(correction ? { correction } : {}) });
  }
  const nfseXml = nfseElement(bodyXml);
  return { ...(nfseXml ? { nfseXml } : {}), messages };
}

/** Every message says the service is down for a while: nothing was processed. */
export function isUnavailableAnswer(answer: IssnetAnswer): boolean {
  return (
    answer.messages.length > 0 &&
    answer.messages.every((m) => UNAVAILABLE_CODES.has(m.code.toUpperCase()))
  );
}

/** "E160 - XML fora do schema (Correção: ...)", at most 500 characters, for the invoice. */
export function describeMessages(messages: IssnetMessage[]): string {
  return messages
    .map((m) => {
      const head = [m.code, m.message].filter(Boolean).join(' - ');
      return m.correction ? `${head} (Correção: ${m.correction})` : head;
    })
    .join('; ')
    .slice(0, 500);
}

/** The lookup says, in words, that there is no NFS-e for the DPS. */
export function saysNotFound(answer: IssnetAnswer): boolean {
  return answer.messages.some((m) =>
    /n[aã]o\s+(foi\s+)?encontrad|inexistente|n[aã]o\s+localizad/i.test(
      m.message,
    ),
  );
}
