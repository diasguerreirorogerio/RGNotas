import { purchaseReturnCfop, purchaseReturnDraft } from './purchase-return';

const KEY = '52261211222333000181550010000004561000004567';

function purchaseXml(opts: { tpNF?: string; dets: string[]; ie?: string }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${KEY}" versao="4.00">
<ide><cUF>52</cUF><nNF>456</nNF><tpNF>${opts.tpNF ?? '1'}</tpNF></ide>
<emit><CNPJ>11222333000181</CNPJ><xNome>Atacado Bom Ltda</xNome>
<enderEmit><xLgr>Rua 1</xLgr><nro>10</nro><xCpl>Sala 2</xCpl><xBairro>Centro</xBairro><cMun>5208707</cMun><xMun>Goiania</xMun><UF>GO</UF><CEP>74000000</CEP></enderEmit>
<IE>${opts.ie ?? '101234567'}</IE><CRT>3</CRT></emit>
${opts.dets.join('\n')}
</infNFe></NFe></nfeProc>`;
}

const det = (n: number, cfop: string, extra = '', tax = '') =>
  `<det nItem="${n}"><prod><cProd>P${n}</cProd><cEAN>SEM GTIN</cEAN><xProd>Produto ${n}</xProd><NCM>21069090</NCM><CFOP>${cfop}</CFOP><uCom>CX</uCom><qCom>2.0000</qCom><vUnCom>10.5000000000</vUnCom><vProd>21.00</vProd>${extra}</prod><imposto>${tax}</imposto></det>`;

describe('purchaseReturnCfop', () => {
  it('turns each purchase operation into its devolução and keeps the state digit', () => {
    expect(purchaseReturnCfop('5102')).toBe('5202');
    expect(purchaseReturnCfop('6101')).toBe('6201');
    expect(purchaseReturnCfop('5405')).toBe('5411');
    expect(purchaseReturnCfop('6403')).toBe('6411');
    expect(purchaseReturnCfop('5910')).toBe('');
    expect(purchaseReturnCfop('7102')).toBe('');
  });
});

describe('purchaseReturnDraft', () => {
  it('makes the supplier the recipient and sends the items back with the devolução CFOP', () => {
    const draft = purchaseReturnDraft(
      purchaseXml({
        dets: [
          det(1, '5102', '<vFrete>1.50</vFrete><vDesc>0.00</vDesc>'),
          det(2, '6405'),
        ],
      }),
    );
    expect(draft).not.toBeNull();
    expect(draft!.accessKey).toBe(KEY);
    expect(draft!.number).toBe('456');
    expect(draft!.supplier).toEqual({
      taxId: '11222333000181',
      name: 'Atacado Bom Ltda',
      indIeDest: '1',
      stateRegistration: '101234567',
      street: 'Rua 1',
      number: '10',
      complement: 'Sala 2',
      district: 'Centro',
      zip: '74000000',
      cityCode: '5208707',
      city: 'Goiania',
      state: 'GO',
    });
    expect(draft!.items).toHaveLength(2);
    expect(draft!.items[0]).toEqual({
      code: 'P1',
      description: 'Produto 1',
      ncm: '21069090',
      purchaseCfop: '5102',
      cfop: '5202',
      unit: 'CX',
      quantity: '2.0000',
      unitPrice: '10.5000000000',
      discount: null,
      freight: '1.50',
      insurance: null,
      other: null,
    });
    expect(draft!.items[1].cfop).toBe('6411');
    expect(draft!.warnings).toEqual([]);
  });

  it('warns about IPI, ICMS-ST and a purchase CFOP without a known devolução', () => {
    const draft = purchaseReturnDraft(
      purchaseXml({
        ie: 'ISENTO',
        dets: [
          det(
            1,
            '5910',
            '',
            '<ICMS><ICMS10><vICMSST>3.00</vICMSST></ICMS10></ICMS><IPI><IPITrib><vIPI>2.10</vIPI></IPITrib></IPI>',
          ),
        ],
      }),
    );
    expect(draft!.supplier.indIeDest).toBe('2');
    expect(draft!.supplier.stateRegistration).toBe('');
    expect(draft!.items[0].cfop).toBe('');
    expect([...draft!.warnings].sort()).toEqual([
      'cfop_unknown',
      'icms_st',
      'ipi',
    ]);
  });

  it('refuses an entrada note or something that is not an NF-e', () => {
    expect(
      purchaseReturnDraft(purchaseXml({ tpNF: '0', dets: [det(1, '1202')] })),
    ).toBeNull();
    expect(purchaseReturnDraft('<resNFe><chNFe>1</chNFe></resNFe>')).toBeNull();
  });
});
