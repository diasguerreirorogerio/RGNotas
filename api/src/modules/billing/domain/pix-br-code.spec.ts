import {
  buildStaticBrCode,
  crc16,
  newPixTxid,
  normalizePixKey,
  pixText,
} from './pix-br-code';

describe('static Pix BR Code', () => {
  it('reproduces the example of the Banco Central manual', () => {
    expect(
      buildStaticBrCode({
        key: '123e4567-e12b-12d1-a456-426655440000',
        name: 'Fulano de Tal',
        city: 'BRASILIA',
        amountCents: null,
        txid: '***',
      }),
    ).toBe(
      '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D',
    );
  });

  it('carries the amount and the txid, and ends with a valid CRC', () => {
    const code = buildStaticBrCode({
      key: '12345678000195',
      name: 'Empresa Ação Ltda',
      city: 'Goiânia',
      amountCents: 4987,
      txid: 'ABC123',
    });
    expect(code).toContain('540549.87');
    expect(code).toContain('5917Empresa Acao Ltda');
    expect(code).toContain('6007Goiania');
    expect(code).toContain('62100506ABC123');
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)));
  });

  it('refuses a txid with symbols', () => {
    expect(() =>
      buildStaticBrCode({
        key: 'a@b.co',
        name: 'A',
        city: 'B',
        amountCents: 100,
        txid: 'AB-1',
      }),
    ).toThrow();
  });

  it('normalizes the five kinds of key', () => {
    expect(normalizePixKey('123.456.789-09')).toEqual({
      key: '12345678909',
      type: 'cpf',
    });
    expect(normalizePixKey('12.345.678/0001-95')).toEqual({
      key: '12345678000195',
      type: 'cnpj',
    });
    expect(normalizePixKey('Ana@Exemplo.com')).toEqual({
      key: 'ana@exemplo.com',
      type: 'email',
    });
    expect(normalizePixKey('+55 (62) 99999-0000')).toEqual({
      key: '+5562999990000',
      type: 'phone',
    });
    expect(normalizePixKey('123E4567-E12B-12D1-A456-426655440000')?.type).toBe(
      'evp',
    );
    expect(normalizePixKey('62999990000x')).toBeNull();
    expect(normalizePixKey('+1 555 0100')).toBeNull();
  });

  it('cleans text and makes letters-and-digits txids', () => {
    expect(pixText('  São   João d’Aliança  ', 15)).toBe('Sao Joao d Alia');
    expect(newPixTxid()).toMatch(/^[A-Z2-9]{12}$/);
  });
});
