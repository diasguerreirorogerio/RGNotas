import { zip } from '../nfe/distribution';

export const CARRIER_CNPJ = '33444555000166';
/** The company of the Postgres harness, as taker. */
export const TAKER_CNPJ = '11222333000181';
export const CTE_KEY = '52261233444555000166570010000004561000004567';
export const CTE_KEY_B = '52261233444555000166570010000004571000004573';

export function procCTe(
  options: { key?: string; toma?: string; destCnpj?: string } = {},
): string {
  const key = options.key ?? CTE_KEY;
  return (
    `<cteProc xmlns="http://www.portalfiscal.inf.br/cte" versao="4.00"><CTe><infCte Id="CTe${key}" versao="4.00">` +
    `<ide><cUF>52</cUF><nCT>456</nCT><serie>1</serie><dhEmi>2026-12-10T09:30:00-03:00</dhEmi>` +
    `<xMunIni>Anápolis</xMunIni><UFIni>GO</UFIni><xMunFim>Goiânia</xMunFim><UFFim>GO</UFFim>` +
    `<toma3><toma>${options.toma ?? '3'}</toma></toma3></ide>` +
    `<emit><CNPJ>${CARRIER_CNPJ}</CNPJ><xNome>Transportes Rápidos &amp; Cia</xNome></emit>` +
    `<rem><CNPJ>99888777000166</CNPJ><xNome>Fornecedor</xNome></rem>` +
    `<dest><CNPJ>${options.destCnpj ?? TAKER_CNPJ}</CNPJ><xNome>Comprador</xNome></dest>` +
    `<vPrest><vTPrest>350.75</vTPrest><vRec>350.75</vRec></vPrest></infCte></CTe>` +
    `<protCTe versao="4.00"><infProt><chCTe>${key}</chCTe><nProt>152260000012345</nProt><cStat>100</cStat></infProt></protCTe></cteProc>`
  );
}

export function procEventoCTe(key = CTE_KEY, tpEvento = '110111'): string {
  return (
    `<procEventoCTe xmlns="http://www.portalfiscal.inf.br/cte" versao="4.00"><eventoCTe versao="4.00"><infEvento Id="ID${tpEvento}${key}001">` +
    `<cOrgao>52</cOrgao><tpAmb>2</tpAmb><CNPJ>${CARRIER_CNPJ}</CNPJ><chCTe>${key}</chCTe>` +
    `<dhEvento>2026-12-11T10:00:00-03:00</dhEvento><tpEvento>${tpEvento}</tpEvento><nSeqEvento>1</nSeqEvento>` +
    `<detEvento versaoEvento="4.00"><evCancCTe><descEvento>Cancelamento</descEvento><nProt>152260000012345</nProt><xJust>Frete lançado em duplicidade</xJust></evCancCTe></detEvento>` +
    `</infEvento></eventoCTe><retEventoCTe versao="4.00"><infEvento><cStat>135</cStat><chCTe>${key}</chCTe>` +
    `<tpEvento>${tpEvento}</tpEvento><nSeqEvento>1</nSeqEvento><nProt>152260000099999</nProt></infEvento></retEventoCTe></procEventoCTe>`
  );
}

export function cteRetDistDFeInt(
  cStat: string,
  options: {
    ultNSU?: string;
    maxNSU?: string;
    docs?: Array<{ nsu: string; schema: string; xml?: string; raw?: string }>;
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
    `<retDistDFeInt xmlns="http://www.portalfiscal.inf.br/cte" versao="1.00"><tpAmb>2</tpAmb><verAplic>1</verAplic>` +
    `<cStat>${cStat}</cStat><xMotivo>${options.xMotivo ?? 'ok'}</xMotivo><dhResp>2026-12-19T10:00:00-03:00</dhResp>` +
    `<ultNSU>${options.ultNSU ?? '000000000000000'}</ultNSU><maxNSU>${options.maxNSU ?? '000000000000000'}</maxNSU>${lot}</retDistDFeInt>`
  );
}
