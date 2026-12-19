import { gzipSync } from 'node:zlib';

/**
 * Answers of the Ambiente Nacional's NF-e distribution (`retDistDFeInt`), built in the test: no real
 * SEFAZ call. The documents are gzip + base64, as the service sends them.
 */
const NS = 'http://www.portalfiscal.inf.br/nfe';

export const SUPPLIER_CNPJ = '11222333000181';
export const BUYER_CNPJ = '45678901000123';
export const KEY_A = '35261211222333000181550010000001231000001234';
export const KEY_B = '35261211222333000181550010000001241000001240';

export function zip(xml: string): string {
  return gzipSync(Buffer.from(xml, 'utf8')).toString('base64');
}

export function resNFe(
  options: { key?: string; cSitNFe?: '1' | '2' | '3'; vNF?: string } = {},
): string {
  return (
    `<resNFe xmlns="${NS}" versao="1.01"><chNFe>${options.key ?? KEY_A}</chNFe>` +
    `<CNPJ>${SUPPLIER_CNPJ}</CNPJ><xNome>Fornecedor Atacado &amp; Cia</xNome><IE>123456789</IE>` +
    '<dhEmi>2026-12-10T09:15:00-03:00</dhEmi><tpNF>1</tpNF>' +
    `<vNF>${options.vNF ?? '273.33'}</vNF><digVal>abc=</digVal>` +
    '<dhRecbto>2026-12-10T09:15:05-03:00</dhRecbto><nProt>135260000000123</nProt>' +
    `<cSitNFe>${options.cSitNFe ?? '1'}</cSitNFe></resNFe>`
  );
}

/** A full authorized `nfeProc` the purchase XML import reads (two items). */
export function procNFe(options: { key?: string; dest?: string } = {}): string {
  const key = options.key ?? KEY_A;
  const item = (
    n: number,
    code: string,
    name: string,
    ncm: string,
    price: string,
  ) =>
    `<det nItem="${n}"><prod><cProd>${code}</cProd><cEAN>SEM GTIN</cEAN><xProd>${name}</xProd>` +
    `<NCM>${ncm}</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>10.0000</qCom>` +
    `<vUnCom>${price}</vUnCom></prod><imposto><ICMS><ICMSSN102><orig>0</orig>` +
    '<CSOSN>102</CSOSN></ICMSSN102></ICMS></imposto></det>';
  return (
    `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="${NS}" versao="4.00"><NFe>` +
    `<infNFe Id="NFe${key}" versao="4.00"><ide><mod>55</mod><serie>1</serie><nNF>123</nNF>` +
    '<dhEmi>2026-12-10T09:15:00-03:00</dhEmi><tpNF>1</tpNF></ide>' +
    `<emit><CNPJ>${SUPPLIER_CNPJ}</CNPJ><xNome>Fornecedor Atacado Ltda</xNome><IE>123456789</IE></emit>` +
    `<dest><CNPJ>${options.dest ?? BUYER_CNPJ}</CNPJ><xNome>Loja</xNome></dest>` +
    item(1, 'F-100', 'Camiseta algodão', '61091000', '20.0000000000') +
    item(2, 'F-200', 'Boné aba reta', '65050022', '7.3333333333') +
    '<total><ICMSTot><vNF>273.33</vNF></ICMSTot></total></infNFe></NFe>' +
    `<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><chNFe>${key}</chNFe>` +
    '<dhRecbto>2026-12-10T09:15:05-03:00</dhRecbto><nProt>135260000000123</nProt>' +
    '<cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe></nfeProc>'
  );
}

export function resEvento(key: string, tpEvento = '110111'): string {
  return (
    `<resEvento xmlns="${NS}" versao="1.01"><cOrgao>35</cOrgao><CNPJ>${SUPPLIER_CNPJ}</CNPJ>` +
    `<chNFe>${key}</chNFe><dhEvento>2026-12-11T10:00:00-03:00</dhEvento>` +
    `<tpEvento>${tpEvento}</tpEvento><nSeqEvento>1</nSeqEvento>` +
    '<xEvento>Cancelamento</xEvento><dhRecbto>2026-12-11T10:00:01-03:00</dhRecbto>' +
    '<nProt>135260000000999</nProt></resEvento>'
  );
}

/** A full correction letter (110110) of the supplier, with its registration. */
export function procEventoNFe(key: string, tpEvento = '110110'): string {
  return (
    `<procEventoNFe xmlns="${NS}" versao="1.00"><evento versao="1.00"><infEvento Id="ID${tpEvento}${key}01">` +
    `<cOrgao>35</cOrgao><tpAmb>2</tpAmb><CNPJ>${SUPPLIER_CNPJ}</CNPJ><chNFe>${key}</chNFe>` +
    `<dhEvento>2026-12-12T09:00:00-03:00</dhEvento><tpEvento>${tpEvento}</tpEvento><nSeqEvento>1</nSeqEvento>` +
    '<verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>Carta de Correcao</descEvento>' +
    '<xCorrecao>Corrigir o endereço de entrega para a Rua B, 100</xCorrecao></detEvento></infEvento></evento>' +
    `<retEvento versao="1.00"><infEvento><tpAmb>2</tpAmb><cStat>135</cStat><chNFe>${key}</chNFe>` +
    `<tpEvento>${tpEvento}</tpEvento><nSeqEvento>1</nSeqEvento><dhRegEvento>2026-12-12T09:00:02-03:00</dhRegEvento>` +
    '<nProt>135260000001000</nProt></infEvento></retEvento></procEventoNFe>'
  );
}

export interface DocZip {
  nsu: string;
  schema: string;
  xml?: string;
  /** Raw content instead of the zipped `xml`. */
  raw?: string;
}

export function retDistDFeInt(
  cStat: string,
  options: {
    ultNSU?: string;
    maxNSU?: string;
    docs?: DocZip[];
    xMotivo?: string;
  } = {},
): string {
  const docs = options.docs ?? [];
  const lot =
    docs.length > 0
      ? '<loteDistDFeInt>' +
        docs
          .map(
            (doc) =>
              `<docZip NSU="${doc.nsu}" schema="${doc.schema}">${doc.raw ?? zip(doc.xml ?? '')}</docZip>`,
          )
          .join('') +
        '</loteDistDFeInt>'
      : '';
  return (
    `<retDistDFeInt xmlns="${NS}" versao="1.01"><tpAmb>2</tpAmb><verAplic>1.6.0</verAplic>` +
    `<cStat>${cStat}</cStat><xMotivo>${options.xMotivo ?? 'Documento(s) localizado(s)'}</xMotivo>` +
    '<dhResp>2026-12-17T10:00:00-03:00</dhResp>' +
    `<ultNSU>${options.ultNSU ?? '000000000000000'}</ultNSU>` +
    `<maxNSU>${options.maxNSU ?? '000000000000000'}</maxNSU>${lot}</retDistDFeInt>`
  );
}

/** The SOAP envelope of the DistDFe answer, wrapped in the method elements as the AN sends it. */
export function distributionSoap(body: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope">' +
    '<soap:Body><nfeDistDFeInteresseResponse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe">' +
    `<nfeDistDFeInteresseResult>${body}</nfeDistDFeInteresseResult></nfeDistDFeInteresseResponse>` +
    '</soap:Body></soap:Envelope>'
  );
}

export function retEnvEvento(cStat: string, lotStat = '128'): string {
  return (
    `<retEnvEvento xmlns="${NS}" versao="1.00"><idLote>1</idLote><tpAmb>2</tpAmb>` +
    `<verAplic>AN_1.0</verAplic><cOrgao>91</cOrgao><cStat>${lotStat}</cStat>` +
    '<xMotivo>Lote de evento processado</xMotivo><retEvento versao="1.00"><infEvento>' +
    `<tpAmb>2</tpAmb><verAplic>AN_1.0</verAplic><cOrgao>91</cOrgao><cStat>${cStat}</cStat>` +
    `<xMotivo>Evento registrado</xMotivo><chNFe>${KEY_A}</chNFe><tpEvento>210210</tpEvento>` +
    '<nSeqEvento>1</nSeqEvento><dhRegEvento>2026-12-17T10:00:00-03:00</dhRegEvento>' +
    `<nProt>891260000000001</nProt></infEvento></retEvento></retEnvEvento>`
  );
}
