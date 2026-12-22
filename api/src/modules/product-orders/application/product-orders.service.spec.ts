import {
  ProductOrdersRepository,
  type LinkableNote,
  type ProductOrder,
  type ProductOrderFields,
  type ProductOrderScope,
  type ProductOrderStatus,
} from '../domain/product-order';
import { ProductOrdersService } from './product-orders.service';

const scope: ProductOrderScope = { tenantId: 't1', environment: 'test' };

const fields = (
  over: Partial<ProductOrderFields> = {},
): ProductOrderFields => ({
  companyId: 'c1',
  customer: {
    name: 'Mercado',
    taxId: null,
    email: null,
    phone: null,
    street: null,
    number: null,
    district: null,
    zip: null,
    cityCode: null,
    city: null,
    state: null,
  },
  items: [
    {
      productId: null,
      code: '',
      gtin: null,
      description: 'Camiseta',
      ncm: '61091000',
      cfop: '5102',
      unit: 'UN',
      quantity: 2,
      unitPrice: 10,
      discount: 0,
    },
  ],
  notes: null,
  deliveryDate: null,
  ...over,
});

class FakeRepository extends ProductOrdersRepository {
  orders = new Map<string, ProductOrder>();
  notes = new Map<string, LinkableNote>();
  companies = new Set(['c1', 'c2']);

  companyBelongs(_scope: ProductOrderScope, id: string) {
    return Promise.resolve(this.companies.has(id));
  }
  create(_scope: ProductOrderScope, f: ProductOrderFields) {
    const order: ProductOrder = {
      id: `o${this.orders.size + 1}`,
      tenantId: scope.tenantId,
      environment: scope.environment,
      number: this.orders.size + 1,
      salespersonId: null,
      salespersonName: null,
      paymentTerms: null,
      externalRef: null,
      ...f,
      totalCents: 2000,
      status: 'open',
      nfeDocumentId: null,
      invoicedAt: null,
      createdAt: new Date('2026-12-20T00:00:00Z'),
      updatedAt: new Date('2026-12-20T00:00:00Z'),
    };
    this.orders.set(order.id, order);
    return Promise.resolve(order);
  }
  byExternalRef(_scope: ProductOrderScope, ref: string) {
    return Promise.resolve(
      [...this.orders.values()].find((o) => o.externalRef === ref) ?? null,
    );
  }
  byId(_scope: ProductOrderScope, id: string) {
    return Promise.resolve(this.orders.get(id) ?? null);
  }
  list() {
    return Promise.resolve({
      items: [...this.orders.values()],
      total: this.orders.size,
    });
  }
  update(
    _scope: ProductOrderScope,
    id: string,
    f: ProductOrderFields,
    from: readonly ProductOrderStatus[],
  ) {
    const order = this.orders.get(id);
    if (!order || !from.includes(order.status)) return Promise.resolve(null);
    const next = { ...order, ...f };
    this.orders.set(id, next);
    return Promise.resolve(next);
  }
  setStatus(
    _scope: ProductOrderScope,
    id: string,
    status: Exclude<ProductOrderStatus, 'invoiced'>,
    from: readonly ProductOrderStatus[],
  ) {
    const order = this.orders.get(id);
    if (!order || !from.includes(order.status)) return Promise.resolve(null);
    const next = { ...order, status };
    this.orders.set(id, next);
    return Promise.resolve(next);
  }
  markInvoiced(
    _scope: ProductOrderScope,
    id: string,
    documentId: string,
    at: Date,
  ) {
    const order = this.orders.get(id);
    if (!order || order.status === 'invoiced') return Promise.resolve(null);
    const next: ProductOrder = {
      ...order,
      status: 'invoiced',
      nfeDocumentId: documentId,
      invoicedAt: at,
    };
    this.orders.set(id, next);
    return Promise.resolve(next);
  }
  delete(
    _scope: ProductOrderScope,
    id: string,
    from: readonly ProductOrderStatus[],
  ) {
    const order = this.orders.get(id);
    if (!order || !from.includes(order.status)) return Promise.resolve(false);
    this.orders.delete(id);
    return Promise.resolve(true);
  }
  note(_scope: ProductOrderScope, id: string) {
    return Promise.resolve(this.notes.get(id) ?? null);
  }
}

async function codeOf(work: Promise<unknown>): Promise<string | undefined> {
  try {
    await work;
  } catch (error) {
    const response = (
      error as { getResponse?: () => { code?: string } }
    ).getResponse?.();
    return response?.code;
  }
  return undefined;
}

describe('ProductOrdersService', () => {
  let repo: FakeRepository;
  let service: ProductOrdersService;

  beforeEach(() => {
    repo = new FakeRepository();
    service = new ProductOrdersService(repo);
    service.now = () => new Date('2026-12-20T15:00:00Z');
  });

  it('creates an order of a company of the workspace, in reais', async () => {
    const order = await service.create(scope, fields());
    expect(order).toMatchObject({ number: 1, total: 20, status: 'open' });
    expect(
      await codeOf(service.create(scope, fields({ companyId: 'nope' }))),
    ).toBe('COMPANY_NOT_FOUND');
  });

  it('refuses a discount above the line', async () => {
    const [line] = fields().items;
    expect(
      await codeOf(
        service.create(scope, fields({ items: [{ ...line, discount: 25 }] })),
      ),
    ).toBe('PRODUCT_ORDER_INVALID');
  });

  it('edits only an open order and explains why not', async () => {
    const order = await service.create(scope, fields());
    await service.setStatus(scope, order.id, 'accepted');
    expect(await codeOf(service.update(scope, order.id, fields()))).toBe(
      'PRODUCT_ORDER_NOT_OPEN',
    );
    expect(await codeOf(service.get(scope, 'missing'))).toBe(
      'PRODUCT_ORDER_NOT_FOUND',
    );
  });

  it('links a live note of the same company, once', async () => {
    const order = await service.create(scope, fields());
    repo.notes.set('n1', { companyId: 'c1', status: 'authorized' });
    repo.notes.set('n2', { companyId: 'c2', status: 'authorized' });
    repo.notes.set('n3', { companyId: 'c1', status: 'rejected' });
    expect(await codeOf(service.linkNote(scope, order.id, 'n2'))).toBe(
      'PRODUCT_ORDER_NOTE_MISMATCH',
    );
    expect(await codeOf(service.linkNote(scope, order.id, 'n3'))).toBe(
      'PRODUCT_ORDER_NOTE_NOT_ISSUED',
    );
    const linked = await service.linkNote(scope, order.id, 'n1');
    expect(linked).toMatchObject({
      status: 'invoiced',
      nfeDocumentId: 'n1',
      invoicedAt: '2026-12-20T15:00:00.000Z',
    });
    await expect(
      service.linkNote(scope, order.id, 'n1'),
    ).resolves.toMatchObject({
      nfeDocumentId: 'n1',
    });
    expect(await codeOf(service.linkNote(scope, order.id, 'n4'))).toBe(
      'PRODUCT_ORDER_ALREADY_INVOICED',
    );
    expect(await codeOf(service.remove(scope, order.id))).toBe(
      'PRODUCT_ORDER_ALREADY_INVOICED',
    );
  });
});
