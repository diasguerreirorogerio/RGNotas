import { cashbackOf, normalizeTaxId } from './loyalty';

describe('loyalty', () => {
  it('works out the cashback in exact cents, half up', () => {
    expect(cashbackOf(10000, '2.00')).toBe(200);
    expect(cashbackOf(1999, '2.50')).toBe(50); // 49.975 → 50
    expect(cashbackOf(1, '1.00')).toBe(0);
    expect(cashbackOf(12345, '0')).toBe(0);
  });

  it('accepts a CPF or a CNPJ, also an alphanumeric one', () => {
    expect(normalizeTaxId('123.456.789-09')).toBe('12345678909');
    expect(normalizeTaxId('12.abc.345/01de-35')).toBe('12ABC34501DE35');
    expect(normalizeTaxId('123')).toBeNull();
  });
});
