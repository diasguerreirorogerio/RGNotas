import { purchaseXml } from '../testing/purchase-xml.fixture';
import { readPurchaseXml, salePrice, unitCost } from './purchase-xml';

const COMPANY = '45.678.901/0001-23';

describe('purchase XML', () => {
  it('reads the supplier, the note and every item as product cells', () => {
    const { file, items } = readPurchaseXml(
      'compra.xml',
      Buffer.from(purchaseXml()),
      COMPANY,
      0,
    );
    expect(file).toEqual({
      name: 'compra.xml',
      error: null,
      issuerName: 'Atacadão',
      issuerTaxId: '11222333000181',
      number: '123',
      items: 2,
      otherRecipient: false,
    });
    expect(items).toEqual([
      {
        item: 1,
        quantity: '10.0000',
        cells: {
          descricao: 'Camiseta algodão',
          codigo: 'F-100',
          gtin: '7891234567895',
          ncm: '61091000',
          cest: '',
          unidade: 'UN',
          preco: '20',
          custo: '20',
          origem: '0',
        },
      },
      {
        item: 2,
        quantity: '10.0000',
        cells: {
          descricao: 'Refrigerante 2L',
          codigo: 'F-200',
          gtin: 'SEM GTIN',
          ncm: '22021000',
          cest: '0300700',
          unidade: 'CX',
          preco: '7.3333',
          custo: '7.3333',
          origem: '0',
          cfop: '5405',
          csosn: '500',
        },
      },
    ]);
  });

  it('adds the markup to the purchase price', () => {
    expect(salePrice('20.0000000000', 50)).toBe('30.00');
    expect(salePrice('7.3333333333', 100)).toBe('14.67');
    expect(salePrice('7.3333333333', 0)).toBe('7.3333');
  });

  it('says when the note was bought by another CNPJ', () => {
    const { file } = readPurchaseXml(
      'outra.xml',
      Buffer.from(purchaseXml({ dest: '99888777000166' })),
      COMPANY,
      0,
    );
    expect(file.otherRecipient).toBe(true);
  });

  it('refuses what is not an NF-e, and never expands entities', () => {
    expect(
      readPurchaseXml(
        'nfce.xml',
        Buffer.from(purchaseXml({ model: '65' })),
        COMPANY,
        0,
      ).file.error,
    ).toBe('not_nfe');
    expect(
      readPurchaseXml('lixo.xml', Buffer.from('não é xml <'), COMPANY, 0).file
        .error,
    ).toBe('unreadable');
    const bomb = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><NFe>&a;</NFe>`;
    expect(readPurchaseXml('x.xml', Buffer.from(bomb), COMPANY, 0)).toEqual({
      file: expect.objectContaining({ error: 'unreadable' }),
      items: [],
    });
  });

  describe('unit cost', () => {
    it('is the item value less the discount plus freight, insurance, other costs, IPI and ST, per unit', () => {
      const cost = unitCost(
        {
          qCom: '4.0000',
          vUnCom: '10.00',
          vProd: '40.00',
          vDesc: '4.00',
          vFrete: '2.00',
          vSeg: '1.00',
          vOutro: '1.00',
        },
        {
          ICMS: {
            ICMS10: { orig: '0', CST: '10', vICMSST: '3.00', vFCPST: '1.00' },
          },
          IPI: { IPITrib: { vIPI: '4.00' } },
        },
      );
      // (40 - 4 + 2 + 1 + 1 + 4 + 3 + 1) / 4
      expect(cost).toBe('12');
    });

    it('rounds to 4 decimals and falls back to the unit price without vProd', () => {
      expect(unitCost({ qCom: '3', vProd: '10.00' })).toBe('3.3333');
      expect(unitCost({ qCom: '2', vUnCom: '1.5' })).toBe('1.5');
    });

    it('is empty when the quantity cannot be read', () => {
      expect(unitCost({ qCom: '0', vProd: '10.00' })).toBe('');
      expect(unitCost({ vProd: '10.00' })).toBe('');
    });
  });
});
