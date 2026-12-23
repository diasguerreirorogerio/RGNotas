import { randomUUID } from 'node:crypto';
import type { AuthContext } from '@/modules/auth/auth-context';
import type { AuthUserService } from '@/modules/auth/application/auth-user.service';
import { permissionsForTenantRole } from '@/modules/auth/domain/permission';
import type { CompanyService } from '@/modules/company/application/company.service';
import {
  createPostgresHarness,
  describePostgres,
  type PostgresHarness,
} from '@/modules/nfe/testing/postgres-harness';
import { TypeormPriceRulesRepository } from '@/modules/price-rules/infra/typeorm-price-rules.repository';
import { ProductOrdersService } from '@/modules/product-orders/application/product-orders.service';
import { TypeormProductOrdersRepository } from '@/modules/product-orders/infra/typeorm-product-orders.repository';
import { SalespeopleService } from '@/modules/salespeople/application/salespeople.service';
import { TypeormSalespeopleRepository } from '@/modules/salespeople/infra/typeorm-salespeople.repository';
import {
  FieldSalesService,
  type SalesActor,
  type SalesOrderInput,
} from './application/field-sales.service';
import type { FieldSalesScope } from './domain/field-sales';
import { TypeormFieldSalesRepository } from './infra/typeorm-field-sales.repository';

const CNPJ = '11222333000181';
const CPF = '52998224725';
const code = (value: string) => ({ response: { code: value } });

describePostgres('Field sales (RLS integration)', () => {
  let h: PostgresHarness;
  let sales: FieldSalesService;
  let orders: ProductOrdersService;
  let people: SalespeopleService;
  let repo: TypeormFieldSalesRepository;
  let scope: FieldSalesScope;
  let ana: SalesActor;
  let bia: SalesActor;
  let boss: SalesActor;
  const water = randomUUID();

  const auth = (role: 'admin' | 'salesperson', authUserId: string) =>
    ({
      authUserId,
      activeTenantId: h.tenantId,
      permissions: permissionsForTenantRole(role),
    }) as unknown as AuthContext;

  const input = (over: Partial<SalesOrderInput> = {}): SalesOrderInput => ({
    externalRef: `FV-${randomUUID().slice(0, 8)}`,
    customer: {
      name: 'Mercearia',
      taxId: CNPJ,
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
    items: [{ productId: water, quantity: 10, unitPrice: 10, discount: 0 }],
    paymentTerms: 'Boleto 30 dias',
    notes: null,
    deliveryDate: null,
    takenAt: null,
    ...over,
  });

  beforeAll(async () => {
    h = await createPostgresHarness('fsales');
    scope = {
      tenantId: h.tenantId,
      environment: 'test',
      companyId: h.companyId,
    };
    repo = new TypeormFieldSalesRepository(h.runtime);
    orders = new ProductOrdersService(
      new TypeormProductOrdersRepository(h.runtime),
    );
    people = new SalespeopleService(
      new TypeormSalespeopleRepository(h.runtime),
    );
    sales = new FieldSalesService(
      repo,
      people,
      orders,
      new TypeormPriceRulesRepository(h.runtime),
      { findById: () => Promise.resolve({}) } as unknown as CompanyService,
      {
        findById: (id: string) => Promise.resolve({ email: `${id}@Loja.com` }),
      } as unknown as AuthUserService,
    );
    await h.admin.query(
      `INSERT INTO "${h.schema}".service_favorites (id,tenant_id,company_id,kind,label,description,code,ncm,unit,unit_price,cost_price)
       VALUES ($1,$2,$3,'product','Água','Água 500 ml','AG500','22011000','CX',10,6)`,
      [water, h.tenantId, h.companyId],
    );
    await people.create(scope, {
      name: 'Ana',
      commissionPercent: '3.00',
      memberEmail: 'ana@loja.com',
      maxDiscountPercent: '5.00',
      monthlyGoalCents: 1000000,
    });
    await people.create(scope, {
      name: 'Bia',
      commissionPercent: '2.00',
      memberEmail: 'bia@loja.com',
    });
    ana = await sales.actor(auth('salesperson', 'ana'), scope);
    bia = await sales.actor(auth('salesperson', 'bia'), scope);
    boss = await sales.actor(auth('admin', 'boss'), scope);
  }, 60000);

  afterAll(async () => {
    await h?.close();
  });

  it('knows who is selling, and refuses who is not linked', async () => {
    expect(ana.salesperson?.name).toBe('Ana');
    // Asking to be another salesperson changes nothing for who only sells.
    const sneaky = await sales.actor(
      auth('salesperson', 'ana'),
      scope,
      bia.salesperson!.id,
    );
    expect(sneaky.salesperson?.name).toBe('Ana');
    await expect(
      sales.actor(auth('salesperson', 'zeca'), scope),
    ).rejects.toMatchObject(code('FIELD_SALES_NOT_LINKED'));
    expect(
      (await sales.companies(auth('salesperson', 'zeca'), scope)).companies,
    ).toEqual([]);
    expect(
      (await sales.companies(auth('salesperson', 'ana'), scope)).companies,
    ).toHaveLength(1);
    await expect(
      people.create(scope, {
        name: 'Outra',
        commissionPercent: '0.00',
        memberEmail: 'ana@loja.com',
      }),
    ).rejects.toMatchObject(code('SALESPERSON_EMAIL_IN_USE'));
  });

  it('creates an order once per reference, even with two at the same time', async () => {
    const once = input();
    const [a, b] = await Promise.all([
      sales.createOrder(ana, once),
      sales.createOrder(ana, once),
    ]);
    expect(a.id).toBe(b.id);
    expect(a).toMatchObject({
      salespersonId: ana.salesperson!.id,
      salespersonName: 'Ana',
      paymentTerms: 'Boleto 30 dias',
      externalRef: once.externalRef,
      totalCents: 10000,
      notes: null,
    });
    await expect(sales.createOrder(bia, once)).rejects.toMatchObject(
      code('FIELD_SALES_REFERENCE_IN_USE'),
    );
  });

  it('holds the salesperson to the discount limit, not the manager', async () => {
    const low = input({
      items: [{ productId: water, quantity: 1, unitPrice: 10, discount: 2 }],
    });
    await expect(sales.createOrder(ana, low)).rejects.toMatchObject(
      code('FIELD_SALES_DISCOUNT_ABOVE_LIMIT'),
    );
    await expect(sales.createOrder(boss, low)).resolves.toMatchObject({
      totalCents: 800,
      salespersonId: null,
    });
  });

  it('shows and changes only the own orders', async () => {
    const mine = await sales.createOrder(ana, input());
    expect((await sales.listOrders(bia, {})).total).toBe(0);
    expect(
      (await sales.listOrders(ana, {})).items.every(
        (o) => o.salespersonId === ana.salesperson!.id,
      ),
    ).toBe(true);
    await expect(
      sales.updateOrder(bia, mine.id, input()),
    ).rejects.toMatchObject(code('PRODUCT_ORDER_NOT_FOUND'));
    const changed = await sales.updateOrder(
      ana,
      mine.id,
      input({ paymentTerms: 'Pix' }),
    );
    expect(changed).toMatchObject({
      paymentTerms: 'Pix',
      externalRef: mine.externalRef,
      salespersonId: ana.salesperson!.id,
    });
    // An edit in the panel does not know these fields and keeps them.
    const panel = await orders.update(scope, mine.id, {
      companyId: h.companyId,
      customer: changed.customer,
      items: changed.items,
      notes: 'x',
      deliveryDate: null,
    });
    expect(panel).toMatchObject({
      paymentTerms: 'Pix',
      salespersonId: ana.salesperson!.id,
    });
  });

  it('keeps each one to their customers, and gives a new one to who brought it', async () => {
    const person = {
      taxId: CPF,
      name: 'Helena',
      email: null,
      phone: '62999887766',
      address: null,
    };
    await sales.saveCustomer(ana, person);
    const of = async (actor: SalesActor) =>
      (await sales.snapshot(actor)).customers.map((c) => c.taxId);
    expect(await of(ana)).toContain(CPF);
    expect(await of(bia)).not.toContain(CPF);
    expect(await of(boss)).toContain(CPF);
    await expect(sales.saveCustomer(bia, person)).rejects.toMatchObject(
      code('FIELD_SALES_CUSTOMER_OF_ANOTHER'),
    );
    await expect(
      sales.createOrder(
        bia,
        input({ customer: { ...input().customer, taxId: CPF } }),
      ),
    ).rejects.toMatchObject(code('FIELD_SALES_CUSTOMER_OF_ANOTHER'));
    await sales.setRoute(ana, CPF, { weekdays: 2, position: 1 });
    await sales.assign(scope, CPF, {
      salespersonId: null,
      weekdays: 0,
      position: 0,
    });
    expect(await of(bia)).toContain(CPF);
    await expect(
      sales.setRoute(ana, '00000000000191', { weekdays: 2, position: 1 }),
    ).rejects.toMatchObject(code('CUSTOMER_NOT_FOUND'));
  });

  it('brings overdue titles, the last purchase and the usual products, never the cost', async () => {
    await sales.saveCustomer(ana, {
      taxId: CNPJ,
      name: 'Mercearia',
      email: null,
      phone: null,
      address: null,
    });
    await h.admin.query(
      `INSERT INTO "${h.schema}".invoice_receivables (tenant_id,environment,company_id,document_type,document_id,amount_cents,due_date,customer_tax_id)
       VALUES ($1,'test',$2,'nfe',gen_random_uuid(),12345,'2026-01-10',$3),($1,'test',$2,'nfe',gen_random_uuid(),500,'2999-01-10',$3)`,
      [h.tenantId, h.companyId, CNPJ],
    );
    const snapshot = await sales.snapshot(ana);
    const customer = snapshot.customers.find((c) => c.taxId === CNPJ)!;
    expect(customer).toMatchObject({
      overdueCents: 12345,
      overdueSince: '2026-01-10',
    });
    expect(customer.lastPurchaseAt).not.toBeNull();
    expect(customer.usual[0]).toMatchObject({ productId: water });
    expect(JSON.stringify(snapshot)).not.toMatch(/cost/i);
    expect(snapshot.salespeople).toEqual([]);
    expect(snapshot.salesperson).toMatchObject({
      maxDiscountPercent: 5,
      monthlyGoalCents: 1000000,
    });
    expect(snapshot.month!.orders).toBeGreaterThan(0);
  });

  it('counts the note of the order for the commission of who sold it', async () => {
    const order = await sales.createOrder(ana, input());
    const note = randomUUID();
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfe_documents (id,tenant_id,company_id,environment,nat_op,id_dest,recipient,totals,payment,idempotency_key,request_hash,status,authorized_at)
       VALUES ($1,$2,$3,'test','Venda',1,'{}','{"vNF":"100.00"}','{}',$4,repeat('a',64),'authorized',now())`,
      [note, h.tenantId, h.companyId, note],
    );
    await orders.linkNote(scope, order.id, note);
    const { month } = (await sales.snapshot(ana)).month!;
    const team = await sales.team(scope, month);
    expect(team.lines.find((l) => l.name === 'Ana')).toMatchObject({
      notes: 1,
      commission: '3.00',
      memberEmail: 'ana@loja.com',
    });
  });

  it('saves a visit once and a photo only when it is an image', async () => {
    const visit = {
      id: randomUUID(),
      customerTaxId: null,
      customerName: 'Bar do Zé',
      outcome: 'closed' as const,
      note: null,
      visitedAt: new Date(),
    };
    await sales.saveVisit(bia, visit);
    await sales.saveVisit(bia, visit);
    expect((await sales.snapshot(bia)).visits).toHaveLength(1);
    expect((await sales.snapshot(ana)).visits).toHaveLength(0);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const { version } = await sales.savePhoto(scope, water, jpeg);
    expect((await sales.products(scope))[0].photo).toBe(version);
    expect((await sales.photo(scope, water)).content).toEqual(jpeg);
    await expect(
      sales.savePhoto(scope, water, Buffer.from('<svg/>')),
    ).rejects.toMatchObject(code('PRODUCT_PHOTO_INVALID'));
    await expect(
      sales.savePhoto(scope, randomUUID(), jpeg),
    ).rejects.toMatchObject(code('PRICE_RULE_PRODUCT_NOT_FOUND'));
  });

  it('keeps the portfolio of another company of the account out of reach', async () => {
    const branch = { ...scope, companyId: randomUUID() };
    await h.admin.query(
      `INSERT INTO "${h.schema}".nfse_companies (id,tenant_id,legal_name,tax_id,environment) VALUES ($1,$2,'Filial','11222333000262','test')`,
      [branch.companyId, h.tenantId],
    );
    const caio = await people.create(branch, {
      name: 'Caio',
      commissionPercent: '1.00',
      memberEmail: 'caio@loja.com',
    });
    const taxId = '15350946056';
    await repo.saveCustomer(branch, {
      taxId,
      name: 'Cliente da filial',
      email: 'compras@filial.com',
      phone: null,
      address: null,
    });
    const seen = async (actor: SalesActor) =>
      (await sales.snapshot(actor)).customers.some((c) => c.taxId === taxId);
    // Free in both companies: anyone may serve it.
    expect(await seen(ana)).toBe(true);
    await sales.assign(branch, taxId, {
      salespersonId: caio.id,
      weekdays: 0,
      position: 0,
    });
    expect(await seen(ana)).toBe(false);
    expect(await seen(boss)).toBe(true);
    const mine = { taxId, name: 'Trocado', email: 'x@x.com', phone: null };
    await expect(
      sales.saveCustomer(ana, { ...mine, address: null }),
    ).rejects.toMatchObject(code('FIELD_SALES_CUSTOMER_OF_ANOTHER'));
    await expect(
      sales.setRoute(ana, taxId, { weekdays: 2, position: 1 }),
    ).rejects.toMatchObject(code('FIELD_SALES_CUSTOMER_OF_ANOTHER'));
    // The same person selling for both companies keeps the customer in both.
    await people.update(branch, caio.id, {
      name: 'Caio',
      commissionPercent: '1.00',
      memberEmail: 'ana@loja.com',
    });
    expect(await seen(ana)).toBe(true);
    expect(await seen(bia)).toBe(false);
  });

  it('gives a free customer to one salesperson only, even when two ask together', async () => {
    const taxId = '39053344705';
    await repo.saveCustomer(scope, {
      taxId,
      name: 'Livre',
      email: null,
      phone: null,
      address: null,
    });
    const route = { weekdays: 2, position: 1 };
    const results = await Promise.allSettled([
      sales.setRoute(ana, taxId, route),
      sales.setRoute(bia, taxId, route),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    // Past the check, the write itself does not take what is already someone's.
    const owner = (await repo.assignment(scope, taxId))!.salespersonId;
    const loser = owner === ana.salesperson!.id ? bia : ana;
    expect(
      await repo.assign(
        scope,
        taxId,
        { salespersonId: loser.salesperson!.id, ...route },
        true,
      ),
    ).toBe(false);
    expect((await repo.assignment(scope, taxId))!.salespersonId).toBe(owner);
  });

  it('refuses a visit with a made up date', async () => {
    const at = (days: number) => ({
      id: randomUUID(),
      customerTaxId: null,
      customerName: 'Padaria',
      outcome: 'closed' as const,
      note: null,
      visitedAt: new Date(Date.now() + days * 86_400_000),
    });
    for (const days of [-61, 2])
      await expect(sales.saveVisit(bia, at(days))).rejects.toMatchObject(
        code('FIELD_SALES_VISIT_DATE_INVALID'),
      );
    await sales.saveVisit(bia, at(-30));
  });

  it('keeps another workspace out', async () => {
    const other = { ...scope, tenantId: randomUUID() };
    expect(await repo.products(other)).toEqual([]);
    expect(await repo.customers(other, '2026-12-22', null)).toEqual([]);
    expect(await repo.photo(other, water)).toBeNull();
    expect(await sales.companies(auth('admin', 'x'), other)).toMatchObject({
      companies: [],
    });
  });
});
