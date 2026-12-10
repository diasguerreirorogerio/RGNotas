import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AdjustStockDto,
  CreateServiceFavoriteDto,
} from './service-favorites.dto';

const fields = async (body: Record<string, unknown>) =>
  (await validate(plainToInstance(CreateServiceFavoriteDto, body))).map(
    (e) => e.property,
  );

describe('CreateServiceFavoriteDto', () => {
  it('a service (default) needs label, description and service code', async () => {
    expect(await fields({})).toEqual(
      expect.arrayContaining(['label', 'description', 'serviceCode']),
    );
    expect(
      await fields({
        label: 'Mensalidade',
        description: 'Consultoria',
        serviceCode: '010101',
      }),
    ).toEqual([]);
  });

  it('a product needs description, NCM (8 digits) and unit price, not a label or service code', async () => {
    expect(
      await fields({
        kind: 'product',
        description: 'Camiseta',
        ncm: '61091000',
        unitPrice: 49.9,
      }),
    ).toEqual([]);
    expect(
      await fields({ kind: 'product', description: 'x', ncm: '123' }),
    ).toEqual(expect.arrayContaining(['ncm', 'unitPrice']));
    expect(
      await fields({
        kind: 'product',
        description: 'x',
        ncm: '61091000',
        unitPrice: 1,
        csosn: '900',
        cfop: '51',
      }),
    ).toEqual(expect.arrayContaining(['csosn', 'cfop']));
  });

  it('refuses an unknown kind', async () => {
    expect(await fields({ kind: 'other', description: 'x' })).toContain('kind');
  });
});

describe('AdjustStockDto', () => {
  const stock = async (body: Record<string, unknown>) =>
    (await validate(plainToInstance(AdjustStockDto, body))).map(
      (e) => e.property,
    );

  it('takes a quantity of zero or more (null stops tracking) and an optional minimum and note', async () => {
    expect(await stock({ quantity: 12.5, min: 3, note: 'Contagem' })).toEqual(
      [],
    );
    expect(await stock({ quantity: null })).toEqual([]);
    expect(await stock({ quantity: -1 })).toEqual(['quantity']);
    expect(await stock({ quantity: 1.23456 })).toEqual(['quantity']);
    expect(await stock({ quantity: 1, min: -1 })).toEqual(['min']);
    expect(await stock({ quantity: 1, note: 'x'.repeat(201) })).toEqual([
      'note',
    ]);
  });
});
