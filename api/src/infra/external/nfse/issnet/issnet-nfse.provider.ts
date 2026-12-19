import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  buildCancelamentoXml,
  buildDpsXml,
  JustificativaCancelamento,
  parseNfseXml,
  TipoAmbienteDps,
} from 'open-nfse';
import type {
  FiscalCancellationReason,
  FiscalCancelResult,
  FiscalIssueResult,
  FiscalProvider,
  FiscalQueryResult,
  ICancelPayload,
  IIssuePayload,
} from '../nfse-fiscal-provider';
import { ParsedCertificateCache } from '../parsed-certificate.cache';
import {
  ISSNET_HOMOLOGATION_URL,
  issnetMunicipality,
  issnetProductionUrl,
  parseIssnetUrlOverrides,
  type IssnetMunicipality,
} from './issnet-municipalities';
import {
  describeMessages,
  isUnavailableAnswer,
  parseIssnetAnswer,
  saysNotFound,
  type IssnetAnswer,
} from './issnet-response';
import { signIssnetXml, type IssnetSigningKey } from './issnet-signer';
import {
  IssnetSoapClient,
  NFSE_NS,
  type IssnetCallResult,
} from './issnet-soap';

/** Code on the invoice when the city refused the note; the text names the city and its message. */
export const MUNICIPAL_REJECTED = 'FISCAL_REJECTED';

const CANCELLATION_REASON: Record<
  FiscalCancellationReason,
  JustificativaCancelamento
> = {
  issue_error: JustificativaCancelamento.ErroEmissao,
  service_not_provided: JustificativaCancelamento.ServicoNaoPrestado,
  other: JustificativaCancelamento.Outros,
};

/** Series and number out of a DPS id ("DPS" + city 7 + type 1 + document 14 + series 5 + number 15). */
export function dpsIdParts(
  idDps: string,
): { series: string; number: string } | null {
  const digits = idDps.startsWith('DPS') ? idDps.slice(3) : idDps;
  if (!/^\d{7}[12][0-9A-Z]{14}\d{20}$/.test(digits)) return null;
  return {
    series: String(Number(digits.slice(22, 27))),
    number: String(Number(digits.slice(27))),
  };
}

/** The NFS-e of an answer, read: access key, number and the XML to store. */
function authorized(xml: string): FiscalIssueResult | null {
  try {
    const nfse = parseNfseXml(xml);
    const accessKey =
      nfse.infNFSe.chaveAcesso || nfse.infNFSe.Id.replace(/^NFS/, '');
    return {
      success: true,
      accessKey,
      nfseNumber: Number(nfse.infNFSe.nNFSe),
      xmlAuthorized: xml,
      requiresReconciliation: false,
    };
  } catch {
    return null;
  }
}

function pendingIssue(errorMessage: string): FiscalIssueResult {
  return { success: false, requiresReconciliation: true, errorMessage };
}

/**
 * NFS-e of Goiânia and Anápolis for companies outside the Simples Nacional: the city's own web
 * service (ISSNet, by Nota Control) in the national layout v1.01. The DPS is the same one the
 * Sefin receives (built by the DpsBuilder), signed with SHA-1 as the city's manual asks, and sent
 * by `GerarNfse` (synchronous, one DPS). Cancellation sends the event 101101 by `CancelarNfse`.
 *
 * Nothing here was tried against the city yet: see `docs/fiscal/nfse-goiania-anapolis.md`.
 */
@Injectable()
export class IssnetNfseProvider implements FiscalProvider {
  private readonly certificates = new ParsedCertificateCache();
  private readonly urlOverrides: Record<string, string>;
  /** `NFSE_SEFIN_ENVIRONMENT=restricted` (homologation mode) also keeps live notes in homologation. */
  private readonly homologationOnly: boolean;
  private readonly soap: IssnetSoapClient;

  constructor(config: ConfigService, @Optional() soap?: IssnetSoapClient) {
    this.urlOverrides = parseIssnetUrlOverrides(
      config.get<string>('NFSE_ISSNET_URLS'),
    );
    this.homologationOnly =
      config.get<string>('NFSE_SEFIN_ENVIRONMENT') === 'restricted';
    this.soap = soap ?? new IssnetSoapClient();
  }

  private production(environment: 'test' | 'live'): boolean {
    return environment === 'live' && !this.homologationOnly;
  }

  urlFor(municipality: IssnetMunicipality, environment: 'test' | 'live') {
    return this.production(environment)
      ? issnetProductionUrl(municipality, this.urlOverrides)
      : ISSNET_HOMOLOGATION_URL;
  }

  private key(
    payload: Pick<IIssuePayload, 'tenantId' | 'pfxBuffer' | 'p12Password'>,
  ): IssnetSigningKey {
    return this.certificates.get(
      payload.tenantId,
      payload.pfxBuffer,
      payload.p12Password,
    );
  }

  private municipalityOf(code: string | undefined): IssnetMunicipality {
    const municipality = issnetMunicipality(code);
    if (!municipality)
      throw new Error(`No city web service for municipality ${code ?? '-'}`);
    return municipality;
  }

  async issue(payload: IIssuePayload): Promise<FiscalIssueResult> {
    const municipality = this.municipalityOf(payload.emitente.codMunicipio);
    if (!payload.preparedDps)
      return {
        success: false,
        requiresReconciliation: false,
        errorCode: 'DPS_LAYOUT_UNSUPPORTED',
        errorMessage: `A NFS-e de ${municipality.name} vai pelo webservice da prefeitura e precisa da DPS no leiaute nacional, que não foi montada para esta nota.`,
      };
    const key = this.key(payload);
    const dps = signIssnetXml(
      buildDpsXml(payload.preparedDps, {
        layout: 'v1.01',
        includeXmlDeclaration: false,
      }),
      'infDPS',
      key,
    );
    const call = await this.soap.call({
      url: this.urlFor(municipality, payload.environment),
      operation: 'GerarNfse',
      dataXml: `<GerarNfseEnvio xmlns="${NFSE_NS}">${dps}</GerarNfseEnvio>`,
      key,
    });
    return this.issueOutcome(call, municipality, payload);
  }

  private async issueOutcome(
    call: IssnetCallResult,
    municipality: IssnetMunicipality,
    payload: IIssuePayload,
  ): Promise<FiscalIssueResult> {
    if (call.kind === 'unavailable')
      return pendingIssue(
        `O webservice da prefeitura de ${municipality.name} não respondeu (${call.reason}); a nota não foi enviada e será tentada de novo.`,
      );
    if (call.kind === 'uncertain')
      return pendingIssue(
        `Sem resposta conclusiva da prefeitura de ${municipality.name} (${call.reason}); a nota será conferida antes de qualquer reenvio.`,
      );
    if (call.kind === 'fault')
      return {
        success: false,
        requiresReconciliation: false,
        errorCode: MUNICIPAL_REJECTED,
        errorMessage: `O webservice da prefeitura de ${municipality.name} recusou a chamada: ${call.message}`,
      };
    const answer = parseIssnetAnswer(call.bodyXml);
    const note = answer.nfseXml ? authorized(answer.nfseXml) : null;
    if (note) return note;
    if (isUnavailableAnswer(answer))
      return pendingIssue(
        `A prefeitura de ${municipality.name} disse que o serviço está fora do ar: ${describeMessages(answer.messages)}`,
      );
    if (answer.messages.length === 0)
      return pendingIssue(
        `A prefeitura de ${municipality.name} respondeu sem nota e sem mensagem; a nota será conferida.`,
      );
    // A DPS already used (a resend after a timeout) is refused: the note it made is looked up.
    const existing = await this.lookUp(payload).catch(() => null);
    if (existing?.status === 'authorized' && existing.xmlAuthorized)
      return {
        success: true,
        accessKey: existing.accessKey,
        nfseNumber: existing.nfseNumber,
        xmlAuthorized: existing.xmlAuthorized,
        requiresReconciliation: false,
      };
    return this.rejection(municipality, answer);
  }

  private rejection(
    municipality: IssnetMunicipality,
    answer: IssnetAnswer,
  ): FiscalIssueResult {
    return {
      success: false,
      requiresReconciliation: false,
      errorCode: MUNICIPAL_REJECTED,
      errorMessage: `A prefeitura de ${municipality.name} recusou a nota: ${describeMessages(answer.messages)}`,
    };
  }

  private lookUp(payload: IIssuePayload): Promise<FiscalQueryResult> {
    const id = payload.preparedDps?.infDPS.Id;
    if (!id) return Promise.resolve({ status: 'not_found' });
    return this.queryByDps(id, payload);
  }

  /** `ConsultarNfseDps`: the NFS-e made from this DPS (series and number) of the provider. */
  async queryByDps(
    idDps: string,
    credentials: IIssuePayload,
  ): Promise<FiscalQueryResult> {
    const municipality = this.municipalityOf(credentials.emitente.codMunicipio);
    const parts = dpsIdParts(idDps);
    if (!parts) throw new Error('Malformed DPS id');
    const registration = credentials.emitente.municipalReg?.replace(/\D/g, '');
    const body =
      `<ConsultarNfseDpsEnvio xmlns="${NFSE_NS}">` +
      `<IdentificacaoDps><NumDPS>${parts.number}</NumDPS><SerieDPS>${parts.series}</SerieDPS></IdentificacaoDps>` +
      `<Prestador><CNPJ>${credentials.emitente.cnpj}</CNPJ>${registration ? `<IM>${registration}</IM>` : ''}</Prestador>` +
      '</ConsultarNfseDpsEnvio>';
    const call = await this.soap.call({
      url: this.urlFor(municipality, credentials.environment),
      operation: 'ConsultarNfseDps',
      dataXml: body,
      key: this.key(credentials),
    });
    if (call.kind !== 'ok')
      throw new Error(
        `ConsultarNfseDps at ${municipality.name}: ${call.kind === 'fault' ? call.message : call.reason}`,
      );
    const answer = parseIssnetAnswer(call.bodyXml);
    const note = answer.nfseXml ? authorized(answer.nfseXml) : null;
    if (note)
      return {
        status: 'authorized',
        accessKey: note.accessKey,
        nfseNumber: note.nfseNumber,
        xmlAuthorized: note.xmlAuthorized,
      };
    // Only an explicit "not found" proves the DPS was never used; any other message is no answer.
    if (saysNotFound(answer)) return { status: 'not_found' };
    throw new Error(
      `ConsultarNfseDps at ${municipality.name}: ${describeMessages(answer.messages) || 'no NFS-e and no message'}`,
    );
  }

  /** Event 101101 signed with the company's certificate, sent by `CancelarNfse`. */
  async cancel(payload: ICancelPayload): Promise<FiscalCancelResult> {
    const municipality = this.municipalityOf(payload.accessKey.slice(0, 7));
    const key = this.key(payload);
    const event = signIssnetXml(
      buildCancelamentoXml(
        {
          chaveAcesso: payload.accessKey,
          autor: { CNPJ: payload.emitenteCnpj },
          cMotivo: CANCELLATION_REASON[payload.reason],
          xMotivo: payload.description,
          tpAmb: this.production(payload.environment)
            ? TipoAmbienteDps.Producao
            : TipoAmbienteDps.Homologacao,
        },
        { includeXmlDeclaration: false },
      ),
      'infPedReg',
      key,
    );
    const call = await this.soap.call({
      url: this.urlFor(municipality, payload.environment),
      operation: 'CancelarNfse',
      dataXml: `<CancelarNfseEnvio xmlns="${NFSE_NS}">${event}</CancelarNfseEnvio>`,
      key,
    });
    if (call.kind === 'unavailable' || call.kind === 'uncertain')
      return {
        status: 'pending',
        errorMessage: `Prefeitura de ${municipality.name} sem resposta (${call.reason})`,
      };
    if (call.kind === 'fault')
      return {
        status: 'rejected',
        errorCode: MUNICIPAL_REJECTED,
        errorMessage: `O webservice da prefeitura de ${municipality.name} recusou a chamada: ${call.message}`,
      };
    const answer = parseIssnetAnswer(call.bodyXml);
    if (isUnavailableAnswer(answer))
      return {
        status: 'pending',
        errorMessage: describeMessages(answer.messages),
      };
    if (answer.messages.length > 0)
      return {
        status: 'rejected',
        errorCode: answer.messages[0].code || MUNICIPAL_REJECTED,
        errorMessage: `A prefeitura de ${municipality.name} recusou o cancelamento: ${describeMessages(answer.messages)}`,
      };
    return { status: 'cancelled' };
  }

  /** The city's web service has no lookup by access key; the authorized XML is kept on our side. */
  queryByAccessKey(): Promise<FiscalQueryResult> {
    return Promise.reject(
      new Error('The city web service has no lookup by access key'),
    );
  }

  retrievePdf(): Promise<Buffer> {
    return Promise.reject(
      new Error('The city web service has no lookup by access key'),
    );
  }
}
