import { NFE_NAMESPACE } from './context';

export const CANCEL_EVENT = '110111';
/** NFC-e only: cancellation by substitution (NT 2018.004). */
export const SUBSTITUTION_CANCEL_EVENT = '110112';
export const CORRECTION_EVENT = '110110';
/** Manifestação do destinatário, "Ciência da Operação": lets the recipient download the full XML. */
export const AWARENESS_EVENT = '210210';
/** Manifestação do destinatário, conclusive answers: confirmed, unknown, not done (with a reason). */
export const CONFIRMATION_EVENT = '210200';
export const UNKNOWN_EVENT = '210220';
export const NOT_DONE_EVENT = '210240';
/** `cOrgao` of the Ambiente Nacional: the recipient's events go to it, whatever the UF of the note. */
export const NATIONAL_ENVIRONMENT_ORGAO = '91';
export const MAX_CORRECTIONS = 20;

/** An event or inutilization request, unsigned: the signer adds `<Signature>` to its parent element. */
export interface BuiltEvent {
  id: string;
  xml: string;
  referenceTag: 'infEvento' | 'infInut';
}

/**
 * `xCondUso` of the correction letter: fixed text of the MOC (and the only value `e110110_v1.00.xsd`
 * accepts), copied literally.
 */
export const CORRECTION_USE_CONDITIONS =
  'A Carta de Correção é disciplinada pelo § 1º-A do art. 7º do Convênio S/N, de 15 de dezembro de 1970 e pode ser utilizada para regularização de erro ocorrido na emissão de documento fiscal, desde que o erro não esteja relacionado com: I - as variáveis que determinam o valor do imposto tais como: base de cálculo, alíquota, diferença de preço, quantidade, valor da operação ou da prestação; II - a correção de dados cadastrais que implique mudança do remetente ou do destinatário; III - a data de emissão ou de saída.';

export interface EventBase {
  accessKey: string;
  cnpj: string;
  /** IBGE code of the UF that receives the event (the one in the access key). */
  cOrgao: string;
  tpAmb: 1 | 2;
  /** `dhEvento` with the offset of the issuer's UF. */
  dhEvento: string;
}

export interface CancelEventInput extends EventBase {
  nSeq: 1;
  protocol: string;
  justification: string;
}

export interface SubstitutionCancelEventInput extends CancelEventInput {
  /** `verAplic`: the version of the issuing application, up to 20 characters. */
  verAplic: string;
  /** `chNFeRef`: the key of the off-line NFC-e (`tpEmis` 9) that replaced this one. */
  substituteKey: string;
}

export interface CorrectionEventInput extends EventBase {
  nSeq: number;
  correction: string;
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** Text of a customer goes through here: `&`, `<`, quotes. */
export function escapeXmlText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

function eventXml(
  input: EventBase & { nSeq: number },
  tpEvento: string,
  detail: string,
): BuiltEvent {
  const id = `ID${tpEvento}${input.accessKey}${String(input.nSeq).padStart(2, '0')}`;
  const xml =
    `<envEvento xmlns="${NFE_NAMESPACE}" versao="1.00"><idLote>1</idLote>` +
    `<evento versao="1.00"><infEvento Id="${id}">` +
    `<cOrgao>${input.cOrgao}</cOrgao><tpAmb>${input.tpAmb}</tpAmb>` +
    `<CNPJ>${input.cnpj}</CNPJ><chNFe>${input.accessKey}</chNFe>` +
    `<dhEvento>${input.dhEvento}</dhEvento><tpEvento>${tpEvento}</tpEvento>` +
    `<nSeqEvento>${input.nSeq}</nSeqEvento><verEvento>1.00</verEvento>` +
    `<detEvento versao="1.00">${detail}</detEvento>` +
    '</infEvento></evento></envEvento>';
  return { id, xml, referenceTag: 'infEvento' };
}

/** Cancellation (110111): always `nSeqEvento` 1, with the protocol of the authorization. */
export function buildCancelEvent(input: CancelEventInput): BuiltEvent {
  return eventXml(
    input,
    CANCEL_EVENT,
    `<descEvento>Cancelamento</descEvento><nProt>${input.protocol}</nProt>` +
      `<xJust>${escapeXmlText(input.justification)}</xJust>`,
  );
}

/**
 * Cancellation by substitution (110112) of a NFC-e issued normally (`tpEmis` 1) that an off-line
 * NFC-e (`tpEmis` 9, already authorized) replaced: the sale went out twice. `nSeqEvento` 1, the
 * author is the issuer (`tpAutor` 1) in the UF of the key (`cOrgaoAutor`).
 */
export function buildSubstitutionCancelEvent(
  input: SubstitutionCancelEventInput,
): BuiltEvent {
  return eventXml(
    input,
    SUBSTITUTION_CANCEL_EVENT,
    '<descEvento>Cancelamento por substituicao</descEvento>' +
      `<cOrgaoAutor>${input.cOrgao}</cOrgaoAutor><tpAutor>1</tpAutor>` +
      `<verAplic>${escapeXmlText(input.verAplic.slice(0, 20))}</verAplic>` +
      `<nProt>${input.protocol}</nProt>` +
      `<xJust>${escapeXmlText(input.justification)}</xJust>` +
      `<chNFeRef>${input.substituteKey}</chNFeRef>`,
  );
}

/** Correction letter (110110): `nSeqEvento` grows with each letter of the same NF-e. */
export function buildCorrectionEvent(input: CorrectionEventInput): BuiltEvent {
  return eventXml(
    input,
    CORRECTION_EVENT,
    '<descEvento>Carta de Correção</descEvento>' +
      `<xCorrecao>${escapeXmlText(input.correction)}</xCorrecao>` +
      `<xCondUso>${CORRECTION_USE_CONDITIONS}</xCondUso>`,
  );
}

/**
 * "Ciência da Operação" (210210) of the recipient: `cOrgao` 91 (Ambiente Nacional), `nSeqEvento` 1,
 * the CNPJ is the recipient's. It only says the note was seen, it does not confirm the operation.
 */
export function buildAwarenessEvent(
  input: Omit<EventBase, 'cOrgao'>,
): BuiltEvent {
  return eventXml(
    { ...input, cOrgao: NATIONAL_ENVIRONMENT_ORGAO, nSeq: 1 },
    AWARENESS_EVENT,
    '<descEvento>Ciencia da Operacao</descEvento>',
  );
}

export type ManifestationKind = 'confirmed' | 'unknown' | 'not_done';

const MANIFESTATION: Record<
  ManifestationKind,
  { tpEvento: string; descEvento: string }
> = {
  confirmed: {
    tpEvento: CONFIRMATION_EVENT,
    descEvento: 'Confirmacao da Operacao',
  },
  unknown: {
    tpEvento: UNKNOWN_EVENT,
    descEvento: 'Desconhecimento da Operacao',
  },
  not_done: { tpEvento: NOT_DONE_EVENT, descEvento: 'Operacao nao Realizada' },
};

/**
 * The conclusive manifestação of the recipient (NT 2020.001): Confirmação da Operação (210200),
 * Desconhecimento da Operação (210220) or Operação não Realizada (210240, whose `xJust` of 15 to
 * 255 characters says why). Like the ciência: `cOrgao` 91, `nSeqEvento` 1, the recipient's CNPJ.
 */
export function buildManifestationEvent(
  input: Omit<EventBase, 'cOrgao'> & {
    kind: ManifestationKind;
    justification?: string;
  },
): BuiltEvent {
  const { tpEvento, descEvento } = MANIFESTATION[input.kind];
  const reason = (input.justification ?? '').trim();
  if (input.kind === 'not_done' && (reason.length < 15 || reason.length > 255))
    throw new Error(
      'Operação não realizada needs a reason of 15 to 255 characters',
    );
  return eventXml(
    { ...input, cOrgao: NATIONAL_ENVIRONMENT_ORGAO, nSeq: 1 },
    tpEvento,
    `<descEvento>${descEvento}</descEvento>` +
      (input.kind === 'not_done'
        ? `<xJust>${escapeXmlText(reason)}</xJust>`
        : ''),
  );
}
