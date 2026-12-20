import {
  ProductOrderInvalidError,
  checkOrderItems,
  itemTotalCents,
  orderTotalCents,
  type ProductOrderItem,
} from './product-order';

const item = (over: Partial<ProductOrderItem> = {}): ProductOrderItem => ({
  productId: null,
  code: 'CAM-1',
  gtin: null,
  description: 'Camiseta',
  ncm: '61091000',
  cfop: '5102',
  unit: 'UN',
  quantity: 3,
  unitPrice: 49.9,
  discount: 0,
  ...over,
});

describe('product order totals', () => {
  it('multiplies, takes the discount off and adds the lines', () => {
    expect(itemTotalCents(item())).toBe(14970);
    expect(itemTotalCents(item({ discount: 9.7 }))).toBe(14000);
    expect(itemTotalCents(item({ quantity: 0.5, unitPrice: 10.01 }))).toBe(501);
    expect(orderTotalCents([item(), item({ quantity: 1, unitPrice: 30 })])).toBe(
      17970,
    );
  });
});

describe('checkOrderItems', () => {
  it('needs a line and refuses a discount above the line', () => {
    expect(() => checkOrderItems([])).toThrow(ProductOrderInvalidError);
    expect(() =>
      checkOrderItems([item({ quantity: 1, unitPrice: 10, discount: 10.01 })]),
    ).toThrow('line 1');
    expect(() =>
      checkOrderItems([item({ quantity: 1, unitPrice: 10, discount: 10 })]),
    ).not.toThrow();
  });
});
