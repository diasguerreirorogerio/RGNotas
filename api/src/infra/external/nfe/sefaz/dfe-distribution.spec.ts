import { gzipSync } from 'node:zlib';
import { MockAgent } from 'undici';
import {
  BUYER_CNPJ,
  distributionSoap,
  KEY_A,
  KEY_B,
  procEventoNFe,
  procNFe,
  resEvento,
  resNFe,
  retDistDFeInt,
  retEnvEvento,
} from '../../../../../test/fixtures/nfe/distribution';
import { makeTestA1 } from '../../../../../test/fixtures/nfe/test-a1';
import { loadCertificate } from './certificate-loader';
import {
  consChNFeXml,
  consNsuXml,
  decodeDocZip,
  DISTRIBUTION_ENDPOINTS,
  distNsuXml,
  NATIONAL_EVENT_ENDPOINTS,
  padNsu,
  parseAwarenessAnswer,
  parseRetDistDFeInt,
  readEvent,
  readResNFe,
  SefazDistributionClient,
  summaryOfProcNFe,
} from './dfe-distribution';
import { SefazSoapClient } from './soap-client';

const query = { tpAmb: 2 as const, cUFAutor: '35', cnpj: BUYER_CNPJ };

describe('distDFeInt messages', () => {
  it('asks by NSU with 15 digits', () => {
    expect(distNsuXml(query, '42')).toBe(
      '<distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01">' +
        `<tpAmb>2</tpAmb><cUFAutor>35</cUFAutor><CNPJ>${BUYER_CNPJ}</CNPJ>` +
        '<distNSU><ultNSU>000000000000042</ultNSU></distNSU></distDFeInt>',
    );
  });

  it('asks one note by its key', () => {
    expect(consChNFeXml(query, KEY_A)).toContain(
      `<consChNFe><chNFe>${KEY_A}</chNFe></consChNFe>`,
    );
  });

  it('asks one NSU again (consNSU)', () => {
    expect(consNsuXml(query, '42')).toContain(
      '<consNSU><NSU>000000000000042</NSU></consNSU></distDFeInt>',
    );
  });

  it('pads and trims the NSU', () => {
    expect(padNsu('')).toBe('000000000000000');
    expect(padNsu('000000000000123')).toBe('000000000000123');
  });
});

describe('parseRetDistDFeInt', () => {
  it('138: reads a summary, a full note, a cancellation and skips what it does not know', () => {
    const answer = parseRetDistDFeInt(
      retDistDFeInt('138', {
        ultNSU: '000000000000004',
        maxNSU: '000000000000010',
        docs: [
          { nsu: '000000000000001', schema: 'resNFe_v1.01.xsd', xml: resNFe() },
          {
            nsu: '000000000000002',
            schema: 'procNFe_v4.00.xsd',
            xml: procNFe({ key: KEY_B }),
          },
          {
            nsu: '000000000000003',
            schema: 'resEvento_v1.01.xsd',
            xml: resEvento(KEY_A),
          },
          {
            nsu: '000000000000004',
            schema: 'procCTe_v3.00.xsd',
            xml: '<cteProc/>',
          },
        ],
      }),
    );
    expect(answer.kind).toBe('documents');
    if (answer.kind !== 'documents') return;
    expect(answer.ultNsu).toBe('000000000000004');
    expect(answer.maxNsu).toBe('000000000000010');
    expect(answer.documents.map((d) => d.kind)).toEqual([
      'summary',
      'full',
      'event',
      'ignored',
    ]);
    const [summary, full, event] = answer.documents;
    if (summary.kind === 'summary')
      expect(summary.summary).toEqual({
        accessKey: KEY_A,
        issuerTaxId: '11222333000181',
        issuerName: 'Fornecedor Atacado & Cia',
        issuerStateRegistration: '123456789',
        issuedAt: '2026-12-10T09:15:00-03:00',
        operationType: '1',
        totalAmount: '273.33',
        protocol: '135260000000123',
        status: 'authorized',
      });
    if (full.kind === 'full') {
      expect(full.summary.accessKey).toBe(KEY_B);
      expect(full.xml).toContain('<nfeProc');
    }
    if (event.kind === 'event')
      expect(event).toMatchObject({
        accessKey: KEY_A,
        eventType: '110111',
        sequence: 1,
        occurredAt: '2026-12-11T10:00:00-03:00',
        registeredAt: '2026-12-11T10:00:01-03:00',
        authorTaxId: '11222333000181',
        authorOrgan: '35',
        description: 'Cancelamento',
        protocol: '135260000000999',
        full: false,
      });
    if (event.kind === 'event') expect(event.xml).toContain('<resEvento');
  });

  it('reads a full procEventoNFe: the correction text and the registration', () => {
    expect(readEvent(procEventoNFe(KEY_A))).toEqual({
      accessKey: KEY_A,
      eventType: '110110',
      sequence: 1,
      occurredAt: '2026-12-12T09:00:00-03:00',
      registeredAt: '2026-12-12T09:00:02-03:00',
      authorTaxId: '11222333000181',
      authorOrgan: '35',
      description: 'Carta de Correcao',
      detail: 'Corrigir o endereço de entrega para a Rua B, 100',
      protocol: '135260000001000',
      full: true,
    });
  });

  it('an event without a key or a type of six digits is not read', () => {
    expect(readEvent(resEvento('123', '110111'))).toBeUndefined();
    expect(readEvent(resEvento(KEY_A, 'abc'))).toBeUndefined();
  });

  it('137: nothing new, with the NSUs', () => {
    expect(
      parseRetDistDFeInt(
        retDistDFeInt('137', {
          ultNSU: '000000000000010',
          maxNSU: '000000000000010',
          xMotivo: 'Nenhum documento localizado',
        }),
      ),
    ).toEqual({
      kind: 'empty',
      ultNsu: '000000000000010',
      maxNsu: '000000000000010',
    });
  });

  it('656: consumo indevido is a throttle, not a rejection', () => {
    expect(
      parseRetDistDFeInt(
        retDistDFeInt('656', { xMotivo: 'Rejeicao: Consumo Indevido' }),
      ),
    ).toEqual({ kind: 'throttled', reason: 'Rejeicao: Consumo Indevido' });
  });

  it('another cStat is a rejection with the reason', () => {
    expect(
      parseRetDistDFeInt(
        retDistDFeInt('593', { xMotivo: 'CNPJ difere do certificado' }),
      ),
    ).toEqual({
      kind: 'rejected',
      cStat: '593',
      reason: 'CNPJ difere do certificado',
    });
  });

  it('reads the denied and cancelled situation of a summary', () => {
    expect(readResNFe(resNFe({ cSitNFe: '2' }))?.status).toBe('denied');
    expect(readResNFe(resNFe({ cSitNFe: '3' }))?.status).toBe('cancelled');
  });

  it('a zip that is not one, or a document with a DOCTYPE, is ignored with its NSU', () => {
    const answer = parseRetDistDFeInt(
      retDistDFeInt('138', {
        ultNSU: '000000000000002',
        maxNSU: '000000000000002',
        docs: [
          {
            nsu: '000000000000001',
            schema: 'resNFe_v1.01.xsd',
            raw: 'not-a-zip',
          },
          {
            nsu: '000000000000002',
            schema: 'resNFe_v1.01.xsd',
            xml: `<!DOCTYPE x [<!ENTITY a "b">]>${resNFe()}`,
          },
        ],
      }),
    );
    if (answer.kind !== 'documents') throw new Error(answer.kind);
    expect(answer.documents).toEqual([
      { nsu: '000000000000001', kind: 'ignored', reason: 'unreadable' },
      { nsu: '000000000000002', kind: 'ignored', reason: 'unreadable' },
    ]);
  });

  it('an answer it does not understand is unavailable', () => {
    expect(parseRetDistDFeInt('<html>erro</html>')).toEqual({
      kind: 'unavailable',
    });
  });
});

describe('decodeDocZip', () => {
  it('refuses a document that unzips past 5 MB', () => {
    const big = gzipSync(Buffer.alloc(6 * 1024 * 1024, 'a')).toString('base64');
    expect(decodeDocZip(big)).toBeUndefined();
  });
});

describe('summaryOfProcNFe', () => {
  it('reads the issuer, the total and the protocol of a full note', () => {
    expect(summaryOfProcNFe(procNFe())).toMatchObject({
      accessKey: KEY_A,
      issuerName: 'Fornecedor Atacado Ltda',
      totalAmount: '273.33',
      protocol: '135260000000123',
      status: 'authorized',
    });
  });
});

describe('parseAwarenessAnswer', () => {
  it('135 registers the ciência', () => {
    expect(parseAwarenessAnswer(retEnvEvento('135'))).toEqual({
      kind: 'registered',
      cStat: '135',
      protocol: '891260000000001',
    });
  });

  it('573 (already registered) counts as registered', () => {
    expect(parseAwarenessAnswer(retEnvEvento('573')).kind).toBe('registered');
  });

  it('another event cStat is a rejection', () => {
    expect(parseAwarenessAnswer(retEnvEvento('650'))).toMatchObject({
      kind: 'rejected',
      cStat: '650',
    });
  });
});

describe('SefazDistributionClient', () => {
  function setup() {
    const { pfx, password } = makeTestA1({ cnpj: BUYER_CNPJ });
    const certificate = loadCertificate(pfx, password);
    const agent = new MockAgent();
    agent.disableNetConnect();
    const soap = new SefazSoapClient({
      dispatcherFor: () => agent,
      logger: () => undefined,
    });
    const logs: unknown[] = [];
    const client = new SefazDistributionClient(soap, 1000, (e) => logs.push(e));
    return { agent, certificate, client, logs };
  }

  it('sends the distDFeInt inside the method wrapper of the AN and reads the answer', async () => {
    const { agent, certificate, client, logs } = setup();
    const url = new URL(DISTRIBUTION_ENDPOINTS[2].url);
    let body = '';
    agent
      .get(url.origin)
      .intercept({ path: url.pathname, method: 'POST' })
      .reply(200, (opts) => {
        body = typeof opts.body === 'string' ? opts.body : '';
        return distributionSoap(
          retDistDFeInt('137', {
            ultNSU: '000000000000005',
            maxNSU: '000000000000005',
          }),
        );
      });
    const answer = await client.distribute(query, '5', certificate);
    expect(answer).toEqual({
      kind: 'empty',
      ultNsu: '000000000000005',
      maxNsu: '000000000000005',
    });
    expect(body).toContain(
      '<nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg><distDFeInt',
    );
    expect(JSON.stringify(logs)).not.toContain(BUYER_CNPJ);
  });

  it('sends the ciência to the RecepcaoEvento of the AN', async () => {
    const { agent, certificate, client } = setup();
    const url = new URL(NATIONAL_EVENT_ENDPOINTS[2].url);
    agent
      .get(url.origin)
      .intercept({ path: url.pathname, method: 'POST' })
      .reply(
        200,
        `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeResultMsg>${retEnvEvento('135')}</nfeResultMsg></soap:Body></soap:Envelope>`,
      );
    expect(
      (await client.sendAwareness(2, '<envEvento/>', certificate)).kind,
    ).toBe('registered');
  });

  it('a CNPJ that is not 14 digits never leaves', async () => {
    const { certificate, client } = setup();
    expect(
      await client.distribute({ ...query, cnpj: '123' }, '0', certificate),
    ).toEqual({ kind: 'unavailable' });
  });
});
