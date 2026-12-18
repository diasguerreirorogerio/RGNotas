import {
  buildInventory,
  defaultInventoryDate,
  endOfDay,
  isInventoryDate,
} from './inventory';
import type { ServiceFavorite } from './service-favorite';

const product = (
  description: string,
  costPrice: number | null,
): ServiceFavorite =>
  ({
    id: `id-${description}`,
    tenantId: 't1',
    companyId: 'c1',
    kind: 'product',
    label: description,
    description,
    code: description.slice(0, 3).toUpperCase(),
    ncm: '61091000',
    unit: 'UN',
    unitPrice: 50,
    costPrice,
  }) as ServiceFavorite;

describe('inventory', () => {
  it('accepts only real days', () => {
    expect(isInventoryDate('2026-12-31')).toBe(true);
    expect(isInventoryDate('2026-02-30')).toBe(false);
    expect(isInventoryDate('31/12/2026')).toBe(false);
  });

  it('ends the day at midnight in São Paulo, or now when the day has not ended', () => {
    const now = new Date('2027-01-10T15:00:00Z');
    expect(endOfDay('2026-12-31', now).toISOString()).toBe(
      '2027-01-01T03:00:00.000Z',
    );
    expect(endOfDay('2027-01-10', now)).toBe(now);
    expect(endOfDay('2027-12-31', now)).toBe(now);
  });

  it('defaults to the last 31/12, or this year in December', () => {
    expect(defaultInventoryDate(new Date('2027-01-05T12:00:00Z'))).toBe(
      '2026-12-31',
    );
    expect(defaultInventoryDate(new Date('2026-12-18T12:00:00Z'))).toBe(
      '2026-12-31',
    );
    // 23:00 of 30/11 in São Paulo, already 01/12 in UTC: still November.
    expect(defaultInventoryDate(new Date('2026-12-01T02:00:00Z'))).toBe(
      '2025-12-31',
    );
  });

  it('values each product at its cost, leaves negative balances out of the total and counts them', () => {
    const asOf = new Date('2027-01-01T03:00:00Z');
    const inventory = buildInventory('2026-12-31', asOf, [
      { product: product('Camiseta', 21.35), quantity: 3 },
      { product: product('Boné', null), quantity: 2 },
      { product: product('Arroz', 4.3333), quantity: 1.5 },
      { product: product('Meia', 5), quantity: 0 },
      { product: product('Calça', 40), quantity: -1 },
    ]);
    expect(inventory.lines.map((l) => [l.description, l.total])).toEqual([
      ['Arroz', 6.5],
      ['Boné', null],
      ['Calça', -40],
      ['Camiseta', 64.05],
    ]);
    expect(inventory).toMatchObject({
      date: '2026-12-31',
      asOf: '2027-01-01T03:00:00.000Z',
      totalValue: 70.55,
      withoutCost: 1,
      negative: 1,
    });
  });
});
