import {
  CARRIER_CNPJ,
  CTE_KEY,
  TAKER_CNPJ,
  cteRetDistDFeInt,
  procCTe,
  procEventoCTe,
} from '../../../../test/fixtures/cte/distribution';
import type { LoadedCertificate } from '@/modules/fiscal-core/domain/ports/xml.port';
import {
  CTE_DISTRIBUTION_ENDPOINTS,
  CteDistributionClient,
  cteDistNsuXml,
  parseCteRetDistDFeInt,
  readProcCTe,
  readProcEventoCTe,
} from './cte-distribution';

const query = { tpAmb: 2 as const, cUFAutor: '52', cnpj: TAKER_CNPJ };

describe('CT-e distribution (NT 2015.002)', () => {
  it('asks by NSU in the CT-e namespace, version 1.00', () => {
    expect(cteDistNsuXml(query, '41')).toBe(
      '<distDFeInt xmlns="http://www.portalfiscal.inf.br/cte" versao="1.00"><tpAmb>2</tpAmb><cUFAutor>52</cUFAutor>' +
        `<CNPJ>${TAKER_CNPJ}</CNPJ><distNSU><ultNSU>000000000000041</ultNSU></distNSU></distDFeInt>`,
    );
  });

  it('reads a procCTe: carrier, value, route and who pays', () => {
    expect(readProcCTe(procCTe())).toEqual({
      accessKey: CTE_KEY,
      number: '456',
      series: '1',
      issuerTaxId: CARRIER_CNPJ,
      issuerName: 'Transportes Rápidos & Cia',
      issuedAt: '2026-12-10T09:30:00-03:00',
      amount: '350.75',
      takerRole: 'recipient',
      takerTaxId: TAKER_CNPJ,
      origin: 'Anápolis/GO',
      destination: 'Goiânia/GO',
      protocol: '152260000012345',
    });
    expect(readProcCTe(procCTe({ toma: '0' }))).toMatchObject({
      takerRole: 'sender',
      takerTaxId: '99888777000166',
    });
    expect(readProcCTe('<cteProc/>')).toBeUndefined();
    expect(
      readProcCTe('<!DOCTYPE x [<!ENTITY a "b">]><cteProc/>'),
    ).toBeUndefined();
  });

  it('reads a procEventoCTe', () => {
    expect(readProcEventoCTe(procEventoCTe())).toEqual({
      accessKey: CTE_KEY,
      eventType: '110111',
      sequence: 1,
      occurredAt: '2026-12-11T10:00:00-03:00',
      description: 'Cancelamento',
      protocol: '152260000099999',
    });
  });

  it('reads the answer: documents, nothing new, the 656 block and refusals', () => {
    const answer = parseCteRetDistDFeInt(
      cteRetDistDFeInt('138', {
        ultNSU: '2',
        maxNSU: '9',
        docs: [
          { nsu: '1', schema: 'procCTe_v4.00.xsd', xml: procCTe() },
          { nsu: '2', schema: 'procEventoCTe_v4.00.xsd', xml: procEventoCTe() },
          { nsu: '3', schema: 'procCTeOS_v4.00.xsd', xml: '<x/>' },
          { nsu: '4', schema: 'procCTe_v4.00.xsd', raw: 'not base64!' },
        ],
      }),
    );
    expect(answer).toMatchObject({
      kind: 'documents',
      ultNsu: '000000000000002',
      maxNsu: '000000000000009',
    });
    const documents = answer.kind === 'documents' ? answer.documents : [];
    expect(documents.map((d) => d.kind)).toEqual([
      'cte',
      'event',
      'ignored',
      'ignored',
    ]);
    expect(parseCteRetDistDFeInt(cteRetDistDFeInt('137'))).toMatchObject({
      kind: 'empty',
    });
    expect(
      parseCteRetDistDFeInt(cteRetDistDFeInt('656', { xMotivo: 'Consumo' })),
    ).toEqual({ kind: 'throttled', reason: 'Consumo' });
    expect(
      parseCteRetDistDFeInt(cteRetDistDFeInt('593', { xMotivo: 'CNPJ' })),
    ).toEqual({ kind: 'rejected', cStat: '593', reason: 'CNPJ' });
    expect(parseCteRetDistDFeInt('<html/>')).toEqual({ kind: 'unavailable' });
  });

  it('calls the CT-e service in cteDadosMsg and logs no key or CNPJ', async () => {
    const soap = {
      call: jest.fn().mockResolvedValue({
        kind: 'ok',
        bodyXml: cteRetDistDFeInt('137', { ultNSU: '5', maxNSU: '5' }),
        durationMs: 1,
      }),
    };
    const log = jest.fn();
    const client = new CteDistributionClient(soap, 1000, log);
    const answer = await client.distribute(query, '0', {} as LoadedCertificate);
    expect(answer).toMatchObject({ kind: 'empty', ultNsu: '000000000000005' });
    expect(soap.call).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: CTE_DISTRIBUTION_ENDPOINTS[2],
        wrapInMethod: true,
        messageElement: 'cteDadosMsg',
      }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain(TAKER_CNPJ);
    await expect(
      client.distribute({ ...query, cnpj: '1' }, '0', {} as LoadedCertificate),
    ).resolves.toEqual({ kind: 'unavailable' });
  });
});
