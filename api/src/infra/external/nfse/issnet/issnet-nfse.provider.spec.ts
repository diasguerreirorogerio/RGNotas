import type { ConfigService } from '@nestjs/config';
import { buildDps } from 'open-nfse';
import { makeTestA1 } from '../../../../../test/fixtures/nfe/test-a1';
import { FakeNfseProvider } from '../fake-nfse.provider';
import { issueParams } from '../issue-params';
import type { ICancelPayload, IIssuePayload } from '../nfse-fiscal-provider';
import { dpsIdParts, IssnetNfseProvider } from './issnet-nfse.provider';
import type { IssnetCallResult, IssnetSoapClient } from './issnet-soap';

const NS = 'http://www.sped.fazenda.gov.br/nfse';
const HOMOLOGATION =
  'https://nfse.issnetonline.com.br/wsnfsenacional/homologacao/nfse.asmx';
const GOIANIA_PRODUCTION =
  'https://nfse.issnetonline.com.br/wsnfsenacional/goiania/nfse.asmx';
const ACCESS_KEY = `52087071211222333000181${'0'.repeat(26)}1`;

const { pfx, password } = makeTestA1({ cnpj: '11222333000181' });

const base: IIssuePayload = {
  invoiceId: 'invoice-1',
  tenantId: 'tenant-1',
  number: 7,
  pfxBuffer: pfx,
  p12Password: password,
  environment: 'test',
  serie: '1',
  competenceDate: new Date('2026-12-01'),
  issuedAt: new Date('2026-12-18T12:00:00-03:00'),
  emitente: {
    cnpj: '11222333000181',
    legalName: 'Empresa Presumido Ltda',
    municipalReg: '123.456',
    codMunicipio: '5208707',
    regime: { opSimpNac: 1, regApTribSN: 1, regEspTrib: 0 },
  },
  tomador: { documento: { CPF: '52998224725' }, nome: 'Cliente' },
  servico: { cTribNac: '010101', descricao: 'Consultoria' },
  valores: { vServ: 1000 },
};

function payload(overrides: Partial<IIssuePayload> = {}): IIssuePayload {
  const merged = { ...base, ...overrides };
  return {
    ...merged,
    preparedDps: buildDps({
      ...issueParams(merged),
      nDPS: '7',
      skipCpfCnpjValidation: true,
    }),
  };
}

async function authorizedXml(): Promise<string> {
  const result = await new FakeNfseProvider().issue({
    ...base,
    pfxBuffer: Buffer.alloc(0),
  });
  return (result.xmlAuthorized ?? '').replace(/^<\?xml[^?]*\?>\s*/, '');
}

const ok = (bodyXml: string): IssnetCallResult => ({ kind: 'ok', bodyXml });
const messages = (code: string, text: string) =>
  ok(
    `<GerarNfseResposta xmlns="${NS}"><ListaMensagemRetorno><MensagemRetorno><Codigo>${code}</Codigo><Mensagem>${text}</Mensagem></MensagemRetorno></ListaMensagemRetorno></GerarNfseResposta>`,
  );

function setup(config: Record<string, string> = {}) {
  const call = jest.fn<Promise<IssnetCallResult>, [unknown]>();
  const soap = { call } as unknown as IssnetSoapClient;
  const provider = new IssnetNfseProvider(
    { get: (key: string) => config[key] } as unknown as ConfigService,
    soap,
  );
  const sent = (index: number) =>
    call.mock.calls[index][0] as {
      url: string;
      operation: string;
      dataXml: string;
    };
  return { provider, call, sent };
}

describe('dpsIdParts', () => {
  it('reads the series and the number of a DPS id, with or without the prefix', () => {
    const id = `DPS520870721122233300018100001${'7'.padStart(15, '0')}`;
    expect(dpsIdParts(id)).toEqual({ series: '1', number: '7' });
    expect(dpsIdParts(id.slice(3))).toEqual({ series: '1', number: '7' });
    expect(dpsIdParts('DPS123')).toBeNull();
  });
});

describe('IssnetNfseProvider.issue', () => {
  it('sends the signed DPS by GerarNfse to the homologation of a test invoice and reads the NFS-e', async () => {
    const { provider, call, sent } = setup();
    const nfse = await authorizedXml();
    call.mockResolvedValueOnce(
      ok(`<GerarNfseResposta xmlns="${NS}">${nfse}</GerarNfseResposta>`),
    );

    const result = await provider.issue(payload());

    expect(result.success).toBe(true);
    expect(result.nfseNumber).toBe(7);
    expect(result.accessKey).toHaveLength(50);
    expect(result.xmlAuthorized).toContain('<NFSe');
    expect(call).toHaveBeenCalledTimes(1);
    const request = sent(0);
    expect(request.url).toBe(HOMOLOGATION);
    expect(request.operation).toBe('GerarNfse');
    expect(request.dataXml).toMatch(
      new RegExp(`^<GerarNfseEnvio xmlns="${NS}"><DPS `),
    );
    expect(request.dataXml).toContain('<IM>123.456</IM>');
    expect(request.dataXml).toContain('<tpAmb>2</tpAmb>');
    expect(request.dataXml).toContain('xmldsig#rsa-sha1');
    expect(request.dataXml).toContain('</Signature></DPS></GerarNfseEnvio>');
  });

  it('sends a live invoice to the city production address', async () => {
    const { provider, call, sent } = setup();
    call.mockResolvedValueOnce(ok(`<GerarNfseResposta xmlns="${NS}"/>`));
    await provider.issue(payload({ environment: 'live' }));
    expect(sent(0).url).toBe(GOIANIA_PRODUCTION);
  });

  it('keeps live invoices in homologation when the app runs in homologation mode', async () => {
    const { provider, call, sent } = setup({
      NFSE_SEFIN_ENVIRONMENT: 'restricted',
    });
    call.mockResolvedValueOnce(ok(`<GerarNfseResposta xmlns="${NS}"/>`));
    await provider.issue(payload({ environment: 'live' }));
    expect(sent(0).url).toBe(HOMOLOGATION);
  });

  it('uses the address set in NFSE_ISSNET_URLS for the city', async () => {
    const { provider, call, sent } = setup({
      NFSE_ISSNET_URLS: JSON.stringify({
        '5208707': 'https://example.gov.br/nfse.asmx',
      }),
    });
    call.mockResolvedValueOnce(ok(`<GerarNfseResposta xmlns="${NS}"/>`));
    await provider.issue(payload({ environment: 'live' }));
    expect(sent(0).url).toBe('https://example.gov.br/nfse.asmx');
  });

  it('rejects with the city message after the lookup finds no NFS-e for the DPS', async () => {
    const { provider, call, sent } = setup();
    call
      .mockResolvedValueOnce(messages('E160', 'XML fora do schema'))
      .mockResolvedValueOnce(messages('E10', 'NFS-e não encontrada'));

    const result = await provider.issue(payload());

    expect(result).toEqual({
      success: false,
      requiresReconciliation: false,
      errorCode: 'FISCAL_REJECTED',
      errorMessage:
        'A prefeitura de Goiânia recusou a nota: E160 - XML fora do schema',
    });
    const lookup = sent(1);
    expect(lookup.operation).toBe('ConsultarNfseDps');
    expect(lookup.dataXml).toContain(
      '<IdentificacaoDps><NumDPS>7</NumDPS><SerieDPS>1</SerieDPS></IdentificacaoDps>',
    );
    expect(lookup.dataXml).toContain(
      '<Prestador><CNPJ>11222333000181</CNPJ><IM>123456</IM></Prestador>',
    );
  });

  it('takes the NFS-e the DPS already made when the resend is refused', async () => {
    const { provider, call } = setup();
    const nfse = await authorizedXml();
    call
      .mockResolvedValueOnce(messages('E031', 'DPS já utilizada'))
      .mockResolvedValueOnce(
        ok(
          `<ConsultarNfseDpsResposta xmlns="${NS}">${nfse}</ConsultarNfseDpsResposta>`,
        ),
      );

    const result = await provider.issue(payload());

    expect(result.success).toBe(true);
    expect(result.nfseNumber).toBe(7);
  });

  it.each([
    [{ kind: 'unavailable', reason: 'ECONNREFUSED' }],
    [{ kind: 'uncertain', reason: 'UND_ERR_HEADERS_TIMEOUT' }],
    [messages('E999', 'Serviço temporariamente indisponível')],
    [ok(`<GerarNfseResposta xmlns="${NS}"/>`)],
  ] as [IssnetCallResult][])(
    'leaves the invoice to be checked again when the answer is not conclusive (%o)',
    async (answer) => {
      const { provider, call } = setup();
      call.mockResolvedValueOnce(answer);
      const result = await provider.issue(payload());
      expect(result.success).toBe(false);
      expect(result.requiresReconciliation).toBe(true);
      expect(call).toHaveBeenCalledTimes(1);
    },
  );

  it('rejects when the web service refuses the call itself (SOAP Fault)', async () => {
    const { provider, call } = setup();
    call.mockResolvedValueOnce({ kind: 'fault', message: 'Bad SOAPAction' });
    const result = await provider.issue(payload());
    expect(result.requiresReconciliation).toBe(false);
    expect(result.errorCode).toBe('FISCAL_REJECTED');
    expect(result.errorMessage).toContain('Bad SOAPAction');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('refuses before sending when the DPS was not built in the national layout', async () => {
    const { provider, call } = setup();
    const result = await provider.issue({ ...base });
    expect(result.errorCode).toBe('DPS_LAYOUT_UNSUPPORTED');
    expect(call).not.toHaveBeenCalled();
  });
});

describe('IssnetNfseProvider.queryByDps', () => {
  const id = payload().preparedDps!.infDPS.Id;

  it('returns the NFS-e of the DPS', async () => {
    const { provider, call } = setup();
    call.mockResolvedValueOnce(
      ok(
        `<ConsultarNfseDpsResposta xmlns="${NS}">${await authorizedXml()}</ConsultarNfseDpsResposta>`,
      ),
    );
    const result = await provider.queryByDps(id, payload());
    expect(result.status).toBe('authorized');
    expect(result.nfseNumber).toBe(7);
  });

  it('says not_found only when the city says so', async () => {
    const { provider, call } = setup();
    call.mockResolvedValueOnce(messages('E10', 'DPS não encontrada'));
    expect(await provider.queryByDps(id, payload())).toEqual({
      status: 'not_found',
    });
  });

  it('throws on any other message or failure, so nothing is discarded by mistake', async () => {
    const { provider, call } = setup();
    call
      .mockResolvedValueOnce(messages('E30', 'Certificado inválido'))
      .mockResolvedValueOnce({ kind: 'uncertain', reason: 'timeout' });
    await expect(provider.queryByDps(id, payload())).rejects.toThrow(
      /Certificado inválido/,
    );
    await expect(provider.queryByDps(id, payload())).rejects.toThrow(/timeout/);
  });
});

describe('IssnetNfseProvider.cancel', () => {
  const cancel: ICancelPayload = {
    invoiceId: 'invoice-1',
    tenantId: 'tenant-1',
    accessKey: ACCESS_KEY,
    environment: 'test',
    pfxBuffer: pfx,
    p12Password: password,
    emitenteCnpj: '11222333000181',
    reason: 'issue_error',
    description: 'Valor digitado errado na nota',
  };

  it('sends the signed event 101101 by CancelarNfse and confirms without messages', async () => {
    const { provider, call, sent } = setup();
    call.mockResolvedValueOnce(
      ok(
        `<CancelarNfseResposta xmlns="${NS}"><RetCancelamento/></CancelarNfseResposta>`,
      ),
    );

    expect(await provider.cancel(cancel)).toEqual({ status: 'cancelled' });

    const request = sent(0);
    expect(request.url).toBe(HOMOLOGATION);
    expect(request.operation).toBe('CancelarNfse');
    expect(request.dataXml).toMatch(
      new RegExp(`^<CancelarNfseEnvio xmlns="${NS}"><pedRegEvento `),
    );
    expect(request.dataXml).toContain(`<chNFSe>${ACCESS_KEY}</chNFSe>`);
    expect(request.dataXml).toContain('<cMotivo>1</cMotivo>');
    expect(request.dataXml).toContain('<tpAmb>2</tpAmb>');
    expect(request.dataXml).toContain('</Signature></pedRegEvento>');
  });

  it('returns the city refusal with its code', async () => {
    const { provider, call } = setup();
    call.mockResolvedValueOnce(
      messages('E512', 'Prazo de cancelamento expirado'),
    );
    expect(await provider.cancel(cancel)).toEqual({
      status: 'rejected',
      errorCode: 'E512',
      errorMessage:
        'A prefeitura de Goiânia recusou o cancelamento: E512 - Prazo de cancelamento expirado',
    });
  });

  it('stays pending when there is no conclusive answer', async () => {
    const { provider, call } = setup();
    call.mockResolvedValueOnce({ kind: 'uncertain', reason: 'timeout' });
    expect((await provider.cancel(cancel)).status).toBe('pending');
  });
});
