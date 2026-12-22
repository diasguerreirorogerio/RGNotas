import type { PriceRule } from '@/modules/price-rules/domain/price-rule';
import {
  lineFloorCents,
  orderDay,
  photoMime,
  priceOfDay,
  resolveLines,
  type CatalogProduct,
} from './field-sales';

const rule: PriceRule = {
  productId: 'p',
  wholesalePrice: '9',
  wholesaleMinQuantity: '10',
  promoPrice: '9.5',
  promoStartsOn: '2026-12-01',
  promoEndsOn: '2026-12-31',
};
const product: CatalogProduct = {
  id: 'p',
  code: 'AG500',
  gtin: null,
  description: 'Água',
  ncm: '22011000',
  cfop: null,
  unit: 'cx',
  unitPrice: 10,
  stockQuantity: null,
  stockMin: null,
  photo: null,
};
const line = (over = {}) => ({
  productId: 'p',
  quantity: 2,
  unitPrice: 10,
  discount: 0,
  ...over,
});
const resolve = (
  l: ReturnType<typeof line>,
  limit: number | null,
  p = product,
) =>
  resolveLines(
    [l],
    new Map([['p', p]]),
    new Map([['p', rule]]),
    '2027-01-05',
    limit,
  );

describe('field sales rules', () => {
  it('uses the lowest price of the day', () => {
    expect(priceOfDay(10, rule, 1, '2026-12-31')).toBe(9.5);
    expect(priceOfDay(10, rule, 1, '2027-01-01')).toBe(10);
    expect(priceOfDay(10, rule, 10, '2026-12-15')).toBe(9);
    expect(priceOfDay(8, rule, 10, '2026-12-15')).toBe(8);
  });

  it('holds the line to the limit, by discount or by a lower price typed', () => {
    expect(resolve(line({ discount: 1 }), 5)).toHaveLength(1);
    expect(resolve(line({ discount: 1.1 }), 5)).toEqual({
      code: 'FIELD_SALES_DISCOUNT_ABOVE_LIMIT',
      description: 'Água',
      minimumCents: 1900,
    });
    expect(resolve(line({ unitPrice: 9 }), 5)).toMatchObject({
      code: 'FIELD_SALES_DISCOUNT_ABOVE_LIMIT',
    });
    expect(resolve(line({ unitPrice: 1 }), null)).toHaveLength(1);
    // The atacado price is not a discount.
    expect(resolve(line({ quantity: 10, unitPrice: 9 }), 0)).toHaveLength(1);
    expect(lineFloorCents(0.333, 3, 0)).toBe(98);
  });

  it('takes the fiscal data from the product, never from the app', () => {
    expect(resolve(line(), 0)).toEqual([
      expect.objectContaining({
        code: 'AG500',
        ncm: '22011000',
        cfop: '5102',
        unit: 'CX',
        description: 'Água',
      }),
    ]);
    expect(resolve(line(), 0, { ...product, ncm: null })).toMatchObject({
      code: 'FIELD_SALES_PRODUCT_UNAVAILABLE',
    });
  });

  it('keeps the promotion of the day the order was taken, for 3 days at most', () => {
    const now = new Date('2027-01-02T12:00:00Z');
    expect(orderDay(null, now)).toBe('2027-01-02');
    expect(orderDay(new Date('2026-12-31T20:00:00Z'), now)).toBe('2026-12-31');
    expect(orderDay(new Date('2026-12-20T20:00:00Z'), now)).toBe('2027-01-02');
    expect(orderDay(new Date('2027-03-01T20:00:00Z'), now)).toBe('2027-01-02');
  });

  it('knows an image by its bytes', () => {
    expect(photoMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(photoMime(Buffer.from('<svg onload=x>'))).toBeNull();
  });
});
