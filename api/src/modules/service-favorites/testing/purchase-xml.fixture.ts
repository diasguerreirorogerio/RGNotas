/** A small authorized NF-e (nfeProc) as a supplier would send it, for the purchase XML tests. */
export function purchaseXml(
  options: {
    dest?: string;
    model?: string;
    items?: Array<{
      cProd: string;
      cEAN?: string;
      xProd: string;
      NCM: string;
      CEST?: string;
      uCom?: string;
      vUnCom: string;
      icms?: string;
    }>;
  } = {},
): string {
  const items = options.items ?? [
    {
      cProd: 'F-100',
      cEAN: '7891234567895',
      xProd: 'Camiseta algodão',
      NCM: '61091000',
      uCom: 'UN',
      vUnCom: '20.0000000000',
      icms: '<ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102>',
    },
    {
      cProd: 'F-200',
      cEAN: 'SEM GTIN',
      xProd: 'Refrigerante 2L',
      NCM: '22021000',
      CEST: '0300700',
      uCom: 'CX',
      vUnCom: '7.3333333333',
      icms: '<ICMS60><orig>0</orig><CST>60</CST></ICMS60>',
    },
  ];
  const det = items
    .map(
      (item, i) =>
        `<det nItem="${i + 1}"><prod><cProd>${item.cProd}</cProd><cEAN>${item.cEAN ?? 'SEM GTIN'}</cEAN><xProd>${item.xProd}</xProd><NCM>${item.NCM}</NCM>${item.CEST ? `<CEST>${item.CEST}</CEST>` : ''}<CFOP>5102</CFOP><uCom>${item.uCom ?? 'UN'}</uCom><qCom>10.0000</qCom><vUnCom>${item.vUnCom}</vUnCom></prod><imposto><ICMS>${item.icms ?? '<ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102>'}</ICMS></imposto></det>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe35261111222333000181550010000001231000001234" versao="4.00"><ide><mod>${options.model ?? '55'}</mod><serie>1</serie><nNF>123</nNF></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Fornecedor Atacado Ltda</xNome><xFant>Atacadão</xFant></emit><dest><CNPJ>${options.dest ?? '45678901000123'}</CNPJ><xNome>Loja</xNome></dest>${det}</infNFe></NFe></nfeProc>`;
}
