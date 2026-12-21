import { randomUUID } from 'node:crypto';
import {
  createPostgresHarness,
  describePostgres,
  type PostgresHarness,
} from '@/modules/nfe/testing/postgres-harness';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import type {
  ProductOrderFields,
  ProductOrderScope,
} from '../domain/product-order';
import { TypeormProductOrdersRepository } from './typeorm-product-orders.repository';

describePostgres('Product orders (RLS integration)', () => {
  let h: PostgresHarness;
  let repo: TypeormProductOrdersRepository;
  let a: ProductOrderScope;
  let aLive: ProductOrderScope;
  const other: ProductOrderScope = {
    tenantId: randomUUID(),
    environment: 'test',
  };
  const noteId = randomUUID();

  const fields = (
    over: Partial<ProductOrderFields> = {},
  ): ProductOrderFields => ({
    companyId: h.companyId,
    customer: {
      name: 'Mercado Boa Vista',
      taxId: '11222333000181',
      email: 'compras@example.com',
      phone: null,
      street: 'Rua A',
      number: '10',
      district: 'Centro',
      zip: '74000000',
      cityCode: '5208707',
      city: 'Goiânia',
      state: 'GO',
    },
    items: [
      {
        productId: null,
        code: 'CAM-1',
        gtin: null,
        description: 'Camiseta',
        ncm: '61091000',
        cfop: '5102',
        unit: 'UN',
        quantity: 3,
        unitPrice: 49.9,
        discount: 9.7,
      },
    ],
    notes: 'Entregar pela manhã',
    deliveryDate: '2027-01-10',
    ...over,
  });

  beforeAll(async () => {
    h = await createPostgresHarness('orders');
    repo = new TypeormProductOrdersRepository(h.runtime);
    a = { tenantId: h.tenantId, environment: 'test' };
    aLive = { tenantId: h.tenantId, environment: 'live' };
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfe_documents (id,tenant_id,company_id,environment,nat_op,id_dest,recipient,totals,payment,idempotency_key,request_hash)
       VALUES ($1,$2,$3,'test','Venda',1,'{}','{}','{}',$4,repeat('a',64))`,
      [noteId, h.tenantId, h.companyId, `order-${noteId}`],
    );
  }, 60000);

  afterAll(async () => {
    await h?.close();
  });

  it('numbers orders per workspace and environment and keeps the total', async () => {
    const first = await repo.create(a, fields());
    const second = await repo.create(a, fields());
    expect([first.number, second.number]).toEqual([1, 2]);
    expect(first.totalCents).toBe(14000);
    expect(first.deliveryDate).toBe('2027-01-10');
    expect(first.items[0]).toMatchObject({ code: 'CAM-1', quantity: 3 });
    expect(await repo.companyBelongs(a, h.companyId)).toBe(true);
    expect(await repo.companyBelongs(aLive, h.companyId)).toBe(false);
    const live = await repo.create(
      aLive,
      fields({ companyId: h.liveCompanyId }),
    );
    expect(live.number).toBe(1);
    const listed = await repo.list(a, { limit: 10, offset: 0 });
    expect(listed.total).toBe(2);
    expect(listed.items.map((o) => o.number)).toEqual([2, 1]);
  });

  it('edits only in the statuses given and links the note once', async () => {
    const order = await repo.create(a, fields());
    const declined = await repo.setStatus(a, order.id, 'declined', ['open']);
    expect(declined?.status).toBe('declined');
    await expect(
      repo.update(a, order.id, fields({ notes: 'x' }), ['open']),
    ).resolves.toBeNull();
    await repo.setStatus(a, order.id, 'open', ['declined']);
    const edited = await repo.update(
      a,
      order.id,
      fields({ notes: 'Outra nota' }),
      ['open'],
    );
    expect(edited?.notes).toBe('Outra nota');
    await expect(repo.note(a, noteId)).resolves.toEqual({
      companyId: h.companyId,
      status: 'queued',
    });
    await expect(repo.note(aLive, noteId)).resolves.toBeNull();
    const at = new Date('2026-12-20T12:00:00Z');
    const linked = await repo.markInvoiced(a, order.id, noteId, at);
    expect(linked).toMatchObject({ status: 'invoiced', nfeDocumentId: noteId });
    await expect(
      repo.markInvoiced(a, order.id, noteId, at),
    ).resolves.toBeNull();
    await expect(
      repo.delete(a, order.id, ['open', 'accepted', 'declined']),
    ).resolves.toBe(false);
  });

  it('keeps another workspace out', async () => {
    const order = await repo.create(a, fields());
    await expect(repo.byId(other, order.id)).resolves.toBeNull();
    await runWithTenant(other.tenantId, async () => {
      const rows: unknown[] = await h.runtime.query(
        `SELECT id FROM "${h.schema}".product_orders`,
      );
      expect(rows).toEqual([]);
    });
  });
});
