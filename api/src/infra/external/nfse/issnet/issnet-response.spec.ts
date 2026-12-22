import {
  describeMessages,
  isUnavailableAnswer,
  parseIssnetAnswer,
  saysNotFound,
} from './issnet-response';

const NS = 'http://www.sped.fazenda.gov.br/nfse';

const message = (code: string, text: string, correction?: string) =>
  `<MensagemRetorno><Codigo>${code}</Codigo><Mensagem>${text}</Mensagem>${correction ? `<Correcao>${correction}</Correcao>` : ''}</MensagemRetorno>`;

describe('parseIssnetAnswer', () => {
  it('reads every message with its code, text and correction', () => {
    const answer = parseIssnetAnswer(
      `<GerarNfseResposta xmlns="${NS}"><ListaMensagemRetorno>${message('E160', 'XML fora do schema &amp; mais', 'Valide no validador')}${message('E183', 'Cabeçalho fora do padrão')}</ListaMensagemRetorno></GerarNfseResposta>`,
    );
    expect(answer.nfseXml).toBeUndefined();
    expect(answer.messages).toEqual([
      {
        code: 'E160',
        message: 'XML fora do schema & mais',
        correction: 'Valide no validador',
      },
      { code: 'E183', message: 'Cabeçalho fora do padrão' },
    ]);
    expect(describeMessages(answer.messages)).toBe(
      'E160 - XML fora do schema & mais (Correção: Valide no validador); E183 - Cabeçalho fora do padrão',
    );
  });

  it('takes the NFS-e out of the answer and keeps its namespace', () => {
    const answer = parseIssnetAnswer(
      `<GerarNfseResposta xmlns="${NS}"><NFSe versao="1.01"><infNFSe Id="NFS1"><nNFSe>12</nNFSe></infNFSe></NFSe></GerarNfseResposta>`,
    );
    expect(answer.nfseXml).toBe(
      `<NFSe xmlns="${NS}" versao="1.01"><infNFSe Id="NFS1"><nNFSe>12</nNFSe></infNFSe></NFSe>`,
    );
    expect(answer.messages).toEqual([]);
  });

  it('keeps an NFS-e that already declares its namespace as it is', () => {
    const nfse = `<NFSe versao="1.01" xmlns="${NS}"><infNFSe Id="NFS1"/></NFSe>`;
    expect(parseIssnetAnswer(`<X>${nfse}</X>`).nfseXml).toBe(nfse);
  });

  it('tells a temporary outage (E999) from a refusal', () => {
    expect(
      isUnavailableAnswer(
        parseIssnetAnswer(message('E999', 'Serviço em construção')),
      ),
    ).toBe(true);
    expect(
      isUnavailableAnswer(
        parseIssnetAnswer(
          message('E999', 'Fora do ar') + message('E160', 'Schema'),
        ),
      ),
    ).toBe(false);
    expect(isUnavailableAnswer(parseIssnetAnswer('<X/>'))).toBe(false);
  });

  it('recognizes a lookup that found no NFS-e only by its words', () => {
    expect(
      saysNotFound(parseIssnetAnswer(message('E10', 'NFS-e não encontrada'))),
    ).toBe(true);
    expect(
      saysNotFound(parseIssnetAnswer(message('E20', 'DPS inexistente'))),
    ).toBe(true);
    expect(
      saysNotFound(parseIssnetAnswer(message('E30', 'Certificado inválido'))),
    ).toBe(false);
  });
});
