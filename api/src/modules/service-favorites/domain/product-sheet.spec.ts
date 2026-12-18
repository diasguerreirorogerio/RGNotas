import { parsePrice, productColumnFor, readProductRow } from './product-sheet';

describe('product spreadsheet', () => {
  it('recognises the common header spellings', () => {
    expect(productColumnFor('Descrição do Produto')).toBe('descricao');
    expect(productColumnFor('Código')).toBe('codigo');
    expect(productColumnFor('EAN')).toBe('gtin');
    expect(productColumnFor('Código de barras')).toBe('gtin');
    expect(productColumnFor('NCM')).toBe('ncm');
    expect(productColumnFor('Preço unitário')).toBe('preco');
    expect(productColumnFor('Valor Unitário')).toBe('preco');
    expect(productColumnFor('Unidade')).toBe('unidade');
    expect(productColumnFor('Origem da mercadoria')).toBe('origem');
    expect(productColumnFor('Preço de custo')).toBe('custo');
    expect(productColumnFor('Custo unitário')).toBe('custo');
    expect(productColumnFor('Estoque')).toBeUndefined();
  });

  it.each([
    ['R$ 1.234,56', 1234.56],
    ['1234,56', 1234.56],
    ['1234.56', 1234.56],
    ['10', 10],
    ['0,0125', 0.0125],
    ['abc', Number.NaN],
    ['-5', Number.NaN],
    ['1,2,3', Number.NaN],
  ])('reads the price %s', (raw, expected) => {
    expect(parsePrice(raw)).toBe(expected);
  });

  it('reads a full row and fixes what Excel changes', () => {
    expect(
      readProductRow({
        descricao: '  Camiseta   algodão ',
        codigo: 'CAM-1',
        gtin: '7891234567895',
        ncm: '6109.10.00',
        cest: '280100',
        cfop: '5.102',
        unidade: 'pc',
        preco: 'R$ 49,90',
        csosn: '102',
        origem: '0 - Nacional',
      }),
    ).toEqual({
      ok: true,
      product: {
        kind: 'product',
        label: 'Camiseta algodão',
        description: 'Camiseta algodão',
        code: 'CAM-1',
        gtin: '7891234567895',
        ncm: '61091000',
        cest: '0280100',
        cfop: '5102',
        unit: 'PC',
        unitPrice: 49.9,
        csosn: '102',
        origin: 0,
        costPrice: null,
      },
    });
  });

  it('puts back the leading zero of an NCM and leaves the optional fields empty', () => {
    const read = readProductRow({
      descricao: 'Arroz',
      ncm: '1006300',
      preco: '25.5',
      gtin: 'SEM GTIN',
    });
    expect(read).toMatchObject({
      ok: true,
      product: {
        ncm: '01006300',
        gtin: null,
        cest: null,
        cfop: null,
        unit: 'UN',
        csosn: null,
        origin: null,
        code: '',
      },
    });
  });

  it('lists every problem of a row', () => {
    expect(
      readProductRow({
        descricao: 'x'.repeat(121),
        codigo: 'c'.repeat(61),
        gtin: '123',
        ncm: '12',
        cest: '1',
        cfop: '51020',
        unidade: 'CAIXAS',
        preco: '1,23456',
        csosn: '900',
        origem: '9',
      }),
    ).toEqual({
      ok: false,
      errors: [
        { field: 'descricao', code: 'too_long' },
        { field: 'codigo', code: 'too_long' },
        { field: 'gtin', code: 'invalid' },
        { field: 'ncm', code: 'invalid' },
        { field: 'cest', code: 'invalid' },
        { field: 'cfop', code: 'invalid' },
        { field: 'preco', code: 'invalid' },
        { field: 'csosn', code: 'invalid' },
        { field: 'origem', code: 'invalid' },
      ],
    });
    expect(readProductRow({ unidade: 'UNIDADE' })).toEqual({
      ok: false,
      errors: [
        { field: 'descricao', code: 'required' },
        { field: 'ncm', code: 'required' },
        { field: 'unidade', code: 'too_long' },
        { field: 'preco', code: 'required' },
      ],
    });
  });

  it('reads the optional unit cost', () => {
    const base = { descricao: 'Arroz 5kg', ncm: '10063021', preco: '29,90' };
    const ok = readProductRow({ ...base, custo: 'R$ 21,35' });
    expect(ok.ok && ok.product.costPrice).toBe(21.35);
    const empty = readProductRow({ ...base, custo: '' });
    expect(empty.ok && empty.product.costPrice).toBeNull();
    expect(readProductRow({ ...base, custo: 'grátis' })).toEqual({
      ok: false,
      errors: [{ field: 'custo', code: 'invalid' }],
    });
  });
});
