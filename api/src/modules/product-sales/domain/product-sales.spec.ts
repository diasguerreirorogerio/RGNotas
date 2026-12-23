import {
  buildProductSales,
  lookbackStart,
  nextDay,
  PRODUCT_SALES_MAX_LINES,
  ProductSalesPeriodError,
  salesPeriod,
  type CatalogProduct,
  type ProductSalesRow,
} from './product-sales';

const now = new Date('2026-12-18T02:00:00Z'); // 17/12 23:00 in São Paulo

const row = (patch: Partial<ProductSalesRow>): ProductSalesRow => ({
  productId: null,
  code: '',
  description: 'Item',
  unit: 'UN',
  soldQuantity: '0',
  returnedQuantity: '0',
  soldAmount: '0.00',
  returnedAmount: '0.00',
  notes: 0,
  lastSoldAt: null,
  ...patch,
});
const product = (patch: Partial<CatalogProduct>): CatalogProduct => ({
  costPrice: null,
  id: 'p',
  code: '',
  description: 'Produto',
  unit: 'UN',
  stockQuantity: null,
  ...patch,
});

describe('salesPeriod', () => {
  it('defaults to the last 30 days ending today in São Paulo', () => {
    expect(salesPeriod(undefined, undefined, now)).toEqual({
      from: '2026-11-18',
      to: '2026-12-17',
    });
    expect(salesPeriod(undefined, '2026-03-31', now)).toEqual({
      from: '2026-03-02',
      to: '2026-03-31',
    });
  });

  it('refuses a future day, an inverted period, more than 366 days and a bad date', () => {
    expect(() => salesPeriod(undefined, '2026-12-18', now)).toThrow(
      ProductSalesPeriodError,
    );
    expect(() => salesPeriod('2026-12-10', '2026-12-01', now)).toThrow(
      ProductSalesPeriodError,
    );
    expect(() => salesPeriod('2025-01-01', '2026-01-02', now)).toThrow(
      ProductSalesPeriodError,
    );
    expect(salesPeriod('2025-01-01', '2026-01-01', now)).toEqual({
      from: '2025-01-01',
      to: '2026-01-01',
    });
    expect(() => salesPeriod('2026-02-30', undefined, now)).toThrow(
      ProductSalesPeriodError,
    );
  });

  it('looks for the last sale a year back, or from the start of a longer period', () => {
    expect(lookbackStart({ from: '2026-12-01', to: '2026-12-15' })).toBe(
      '2025-12-15',
    );
    expect(lookbackStart({ from: '2025-12-01', to: '2026-12-01' })).toBe(
      '2025-12-01',
    );
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
  });
});

describe('buildProductSales', () => {
  const period = { from: '2026-12-01', to: '2026-12-15' };

  it('nets the devoluções, names catalog lines by the product and sorts by revenue', () => {
    const report = buildProductSales(
      period,
      [
        row({
          productId: 'a',
          description: 'camiseta azul',
          soldQuantity: '3',
          returnedQuantity: '1',
          soldAmount: '60.00',
          returnedAmount: '20.00',
          notes: 2,
        }),
        row({
          code: 'X',
          description: 'Avulso',
          soldQuantity: '1.5',
          soldAmount: '45.10',
          notes: 1,
        }),
        row({ productId: 'b', returnedQuantity: '2', returnedAmount: '18.00' }),
      ],
      [
        product({
          id: 'a',
          code: 'A1',
          description: 'Camiseta',
          stockQuantity: '8.0000',
        }),
        product({ id: 'b', description: 'Meia' }),
        product({ id: 'c', description: 'Boné', stockQuantity: '2' }),
      ],
      now,
    );
    expect(
      report.products.map((p) => [
        p.description,
        p.quantity,
        p.returned,
        p.amount,
        p.stockQuantity,
      ]),
    ).toEqual([
      ['Avulso', '1.5', '0', '45.10', null],
      ['Camiseta', '2', '1', '40.00', '8.0000'],
      ['Meia', '-2', '2', '-18.00', null],
    ]);
    expect(report.products[1].code).toBe('A1');
    // Only the products that sold leave the idle list: one only given back stays in it.
    expect(report.idle.map((p) => p.description)).toEqual(['Boné', 'Meia']);
    expect(report.totals).toMatchObject({
      quantityLines: 3,
      amount: '67.10',
      returnedAmount: '38.00',
    });
    expect(report.truncated).toBe(false);
    expect(report.generatedAt).toBe(now.toISOString());
  });

  it('puts more stock first among the idle products, then the oldest last sale', () => {
    const report = buildProductSales(
      period,
      [
        row({ productId: 'old', lastSoldAt: '2026-05-01T12:00:00.000Z' }),
        row({ productId: 'new', lastSoldAt: '2026-10-01T12:00:00.000Z' }),
      ],
      [
        product({ id: 'none', description: 'Sem estoque' }),
        product({ id: 'new', description: 'Novo', stockQuantity: '5' }),
        product({ id: 'old', description: 'Velho', stockQuantity: '5' }),
        product({ id: 'big', description: 'Muito', stockQuantity: '40' }),
      ],
      now,
    );
    expect(report.idle.map((p) => [p.description, p.lastSoldAt])).toEqual([
      ['Muito', null],
      ['Velho', '2026-05-01T12:00:00.000Z'],
      ['Novo', '2026-10-01T12:00:00.000Z'],
      ['Sem estoque', null],
    ]);
    expect(report.products).toEqual([]);
  });

  it('cuts long lists and says so, keeping the totals of every line', () => {
    const rows = Array.from({ length: PRODUCT_SALES_MAX_LINES + 1 }, (_, i) =>
      row({
        code: String(i),
        description: `Item ${i}`,
        soldQuantity: '1',
        soldAmount: '1.00',
        notes: 1,
      }),
    );
    const report = buildProductSales(period, rows, [], now);
    expect(report.products).toHaveLength(PRODUCT_SALES_MAX_LINES);
    expect(report.totals.amount).toBe(`${PRODUCT_SALES_MAX_LINES + 1}.00`);
    expect(report.truncated).toBe(true);
  });

  it('works out cost, profit and margin from the current unit cost', () => {
    const report = buildProductSales(
      { from: '2026-12-01', to: '2026-12-10' },
      [
        row({ productId: 'a', soldQuantity: '3', soldAmount: '30.00' }),
        row({
          productId: 'b',
          code: 'B',
          soldQuantity: '2',
          soldAmount: '10.00',
        }),
        row({
          productId: null,
          code: 'X',
          soldQuantity: '1',
          soldAmount: '5.00',
        }),
      ],
      [
        product({ id: 'a', costPrice: '6.5' }),
        product({ id: 'b', costPrice: '7' }),
      ],
    );
    const a = report.products.find((l) => l.productId === 'a')!;
    expect(a).toMatchObject({ cost: '19.50', profit: '10.50', margin: 35 });
    const b = report.products.find((l) => l.productId === 'b')!;
    expect(b).toMatchObject({ cost: '14.00', profit: '-4.00', margin: -40 });
    expect(report.products.find((l) => l.code === 'X')).toMatchObject({
      cost: null,
      profit: null,
      margin: null,
    });
    expect(report.totals).toMatchObject({
      costedAmount: '40.00',
      cost: '33.50',
      profit: '6.50',
      margin: 16.3,
      belowCost: 1,
    });
  });
});
