import { createHmac, randomBytes } from 'node:crypto';
import {
  mapNuvemshopOrder,
  matchProduct,
  parseNuvemshopEvent,
  ufOf,
  validNuvemshopSignature,
  type CatalogProduct,
} from './online-order';

const catalog: CatalogProduct[] = [
  {
    id: 'p1',
    code: 'CAM-P',
    description: 'Camiseta P',
    ncm: '61091000',
    cfop: '5102',
    unit: 'UN',
  },
  {
    id: 'p2',
    code: '',
    description: 'Caneca Branca',
    ncm: '69120000',
    cfop: '5102',
    unit: 'UN',
  },
];

const order = {
  id: 871254203,
  number: 1042,
  contact_name: 'Ana Lima',
  contact_email: 'ANA@EXAMPLE.COM',
  contact_identification: '529.982.247-25',
  shipping_address: {
    address: 'Rua 9',
    number: '120',
    floor: 'Apto 3',
    locality: 'Setor Oeste',
    city: 'Goiânia',
    province: 'Goiás',
    zipcode: '74120-020',
  },
  products: [
    { name: 'Camiseta P (Azul)', sku: 'CAM-P', price: '59.90', quantity: 2 },
    { name: 'caneca branca', sku: null, price: '35.00', quantity: '1' },
    { name: 'Brinde', sku: 'X', price: '0.00', quantity: 0 },
  ],
  shipping_cost_customer: '18.50',
  discount: '5.00',
  total: '168.30',
  paid_at: '2026-12-20T14:00:00+0000',
};

describe('mapNuvemshopOrder', () => {
  it('maps the buyer, the address and each line to the saved product', () => {
    const mapped = mapNuvemshopOrder(order, catalog);
    expect(mapped).toMatchObject({
      externalId: '871254203',
      externalNumber: '1042',
      shippingCents: 1850,
      discountCents: 500,
      totalCents: 16830,
      customer: {
        name: 'Ana Lima',
        taxId: '52998224725',
        email: 'ana@example.com',
        complement: 'Apto 3',
        district: 'Setor Oeste',
        zip: '74120020',
        city: 'Goiânia',
        state: 'GO',
      },
    });
    expect(mapped.items).toEqual([
      {
        productId: 'p1',
        sku: 'CAM-P',
        description: 'Camiseta P',
        ncm: '61091000',
        cfop: '5102',
        unit: 'UN',
        quantity: 2,
        unitPrice: 59.9,
      },
      {
        productId: 'p2',
        sku: null,
        description: 'Caneca Branca',
        ncm: '69120000',
        cfop: '5102',
        unit: 'UN',
        quantity: 1,
        unitPrice: 35,
      },
    ]);
    expect(mapped.paidAt?.toISOString()).toBe('2026-12-20T14:00:00.000Z');
  });

  it('keeps an unknown product without NCM and drops a masked document', () => {
    const mapped = mapNuvemshopOrder(
      {
        ...order,
        contact_identification: '***.***.247-25',
        products: [{ name: 'Novo', price: '10', quantity: 1 }],
      },
      catalog,
    );
    expect(mapped.customer.taxId).toBeNull();
    expect(mapped.items[0]).toMatchObject({
      productId: null,
      ncm: '',
      description: 'Novo',
    });
  });

  it('reads the state by name or by its letters', () => {
    expect(ufOf('São Paulo')).toBe('SP');
    expect(ufOf('df')).toBe('DF');
    expect(ufOf('XX')).toBeNull();
    expect(ufOf(undefined)).toBeNull();
  });

  it('prefers the SKU, then the name', () => {
    expect(matchProduct(catalog, 'CAM-P', 'other')?.id).toBe('p1');
    expect(matchProduct(catalog, 'none', 'CANECA BRANCA')?.id).toBe('p2');
    expect(matchProduct(catalog, null, 'Nada')).toBeUndefined();
  });
});

describe('Nuvemshop webhook', () => {
  // A fresh key per run: a test value, never a real app secret.
  const secret = randomBytes(16).toString('hex');
  const body = Buffer.from(
    JSON.stringify({ store_id: 123, event: 'order/paid', id: 456 }),
  );

  it('checks the signature of the raw body', () => {
    const hex = createHmac('sha256', secret).update(body).digest('hex');
    expect(validNuvemshopSignature(body, secret, hex)).toBe(true);
    expect(validNuvemshopSignature(body, 'other-secret', hex)).toBe(false);
    expect(validNuvemshopSignature(body, secret, undefined)).toBe(false);
    expect(validNuvemshopSignature(Buffer.from('{}'), secret, hex)).toBe(false);
  });

  it('reads the event and refuses anything else', () => {
    expect(parseNuvemshopEvent(body)).toEqual({
      storeId: '123',
      event: 'order/paid',
      orderId: '456',
    });
    expect(parseNuvemshopEvent(Buffer.from('not json'))).toBeNull();
    expect(
      parseNuvemshopEvent(
        Buffer.from(JSON.stringify({ store_id: '1/../2', event: 'x', id: 1 })),
      ),
    ).toBeNull();
  });
});
