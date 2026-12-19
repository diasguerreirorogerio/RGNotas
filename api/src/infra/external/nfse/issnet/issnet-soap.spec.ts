import { MockAgent } from 'undici';
import {
  buildIssnetEnvelope,
  escapeXmlText,
  extractIssnetResult,
  ISSNET_HEADER,
  IssnetSoapClient,
  issnetSoapAction,
  soapFaultMessage,
  unescapeXmlText,
} from './issnet-soap';

const URL_ =
  'https://nfse.issnetonline.com.br/wsnfsenacional/goiania/nfse.asmx';
const ANSWER =
  '<GerarNfseResposta xmlns="http://www.sped.fazenda.gov.br/nfse"><ListaMensagemRetorno><MensagemRetorno><Codigo>E160</Codigo><Mensagem>XML fora do schema &amp; mais</Mensagem></MensagemRetorno></ListaMensagemRetorno></GerarNfseResposta>';

const soapAnswer = (operation: string, inner: string) =>
  '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>' +
  `<${operation}Response xmlns="http://www.sped.fazenda.gov.br/nfse"><${operation}Result>${inner}</${operation}Result></${operation}Response>` +
  '</soap:Body></soap:Envelope>';

const FAULT =
  '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault><faultcode>soap:Client</faultcode><faultstring>Server did not recognize the value of HTTP Header SOAPAction</faultstring></soap:Fault></soap:Body></soap:Envelope>';

describe('ISSNet SOAP messages', () => {
  it('escapes and unescapes the XML text both ways', () => {
    const xml = '<a b="1">x &amp; y</a>';
    expect(unescapeXmlText(escapeXmlText(xml))).toBe(xml);
    expect(unescapeXmlText('&#233;&#xE9;')).toBe('éé');
  });

  it('sends the header and the data as escaped text inside the operation', () => {
    const envelope = buildIssnetEnvelope(
      'GerarNfse',
      '<?xml version="1.0" encoding="UTF-8"?><GerarNfseEnvio xmlns="http://www.sped.fazenda.gov.br/nfse"><DPS/></GerarNfseEnvio>',
    );
    expect(envelope).toContain(
      'xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"',
    );
    expect(envelope).toContain('<soapenv:Body><nfse:GerarNfse>');
    expect(envelope).toContain(
      `<nfseCabecMsg>${escapeXmlText(ISSNET_HEADER)}</nfseCabecMsg>`,
    );
    expect(envelope).toContain(
      '<nfseDadosMsg>&lt;GerarNfseEnvio xmlns=&quot;http://www.sped.fazenda.gov.br/nfse&quot;&gt;&lt;DPS/&gt;&lt;/GerarNfseEnvio&gt;</nfseDadosMsg>',
    );
    expect(envelope).not.toContain('&lt;?xml');
  });

  it('uses the version 1.01 in the header', () => {
    expect(ISSNET_HEADER).toBe(
      '<cabecalho versao="1.01" xmlns="http://www.sped.fazenda.gov.br/nfse"><versaoDados>1.01</versaoDados></cabecalho>',
    );
  });

  it('names the action after the namespace and the operation', () => {
    expect(issnetSoapAction('CancelarNfse')).toBe(
      'http://www.sped.fazenda.gov.br/nfse/CancelarNfse',
    );
  });

  it('reads the answer sent as escaped text, as CDATA or as elements', () => {
    expect(
      extractIssnetResult(
        soapAnswer('GerarNfse', escapeXmlText(ANSWER)),
        'GerarNfse',
      ),
    ).toBe(ANSWER);
    expect(
      extractIssnetResult(
        soapAnswer('GerarNfse', `<![CDATA[${ANSWER}]]>`),
        'GerarNfse',
      ),
    ).toBe(ANSWER);
    expect(
      extractIssnetResult(soapAnswer('GerarNfse', ANSWER), 'GerarNfse'),
    ).toBe(ANSWER);
    expect(
      extractIssnetResult(soapAnswer('GerarNfse', ''), 'GerarNfse'),
    ).toBeNull();
    expect(
      extractIssnetResult(soapAnswer('CancelarNfse', ANSWER), 'GerarNfse'),
    ).toBeNull();
  });

  it('reads the text of a SOAP Fault', () => {
    expect(soapFaultMessage(FAULT)).toBe(
      'Server did not recognize the value of HTTP Header SOAPAction',
    );
    expect(soapFaultMessage(soapAnswer('GerarNfse', ANSWER))).toBeNull();
  });
});

describe('IssnetSoapClient', () => {
  const key = { certPem: 'cert', keyPem: 'key' };

  function setup() {
    const agent = new MockAgent();
    agent.disableNetConnect();
    const client = new IssnetSoapClient({
      dispatcherFor: () => agent,
      timeoutMs: 1000,
    });
    const pool = agent.get(new URL(URL_).origin);
    const call = () =>
      client.call({
        url: URL_,
        operation: 'GerarNfse',
        dataXml: '<GerarNfseEnvio/>',
        key,
      });
    return { pool, call };
  }

  it('posts SOAP 1.1 with the SOAPAction header and returns the answer document', async () => {
    const { pool, call } = setup();
    let headers: Record<string, string> | undefined;
    pool
      .intercept({ path: '/wsnfsenacional/goiania/nfse.asmx', method: 'POST' })
      .reply(200, (opts) => {
        headers = opts.headers as Record<string, string>;
        return soapAnswer('GerarNfse', escapeXmlText(ANSWER));
      });
    expect(await call()).toEqual({ kind: 'ok', bodyXml: ANSWER });
    expect(headers?.['content-type']).toBe('text/xml; charset=utf-8');
    expect(headers?.soapaction).toBe(
      '"http://www.sped.fazenda.gov.br/nfse/GerarNfse"',
    );
  });

  it('turns a SOAP Fault into a refusal of the call', async () => {
    const { pool, call } = setup();
    pool
      .intercept({ path: '/wsnfsenacional/goiania/nfse.asmx', method: 'POST' })
      .reply(500, FAULT);
    expect(await call()).toEqual({
      kind: 'fault',
      message: 'Server did not recognize the value of HTTP Header SOAPAction',
    });
  });

  it('treats a 5xx without a Fault as uncertain', async () => {
    const { pool, call } = setup();
    pool
      .intercept({ path: '/wsnfsenacional/goiania/nfse.asmx', method: 'POST' })
      .reply(503, 'down');
    expect(await call()).toEqual({ kind: 'uncertain', reason: 'http-503' });
  });

  it('treats an answer without the result as uncertain', async () => {
    const { pool, call } = setup();
    pool
      .intercept({ path: '/wsnfsenacional/goiania/nfse.asmx', method: 'POST' })
      .reply(200, '<html>maintenance</html>');
    expect(await call()).toEqual({ kind: 'uncertain', reason: 'no-result' });
  });

  it('says nothing was sent when the connection is refused', async () => {
    const { pool, call } = setup();
    pool
      .intercept({ path: '/wsnfsenacional/goiania/nfse.asmx', method: 'POST' })
      .replyWithError(
        Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }),
      );
    expect(await call()).toEqual({
      kind: 'unavailable',
      reason: 'ECONNREFUSED',
    });
  });

  it('treats a timeout after sending as uncertain', async () => {
    const { pool, call } = setup();
    pool
      .intercept({ path: '/wsnfsenacional/goiania/nfse.asmx', method: 'POST' })
      .replyWithError(
        Object.assign(new Error('timeout'), {
          code: 'UND_ERR_HEADERS_TIMEOUT',
        }),
      );
    expect(await call()).toEqual({
      kind: 'uncertain',
      reason: 'UND_ERR_HEADERS_TIMEOUT',
    });
  });
});
