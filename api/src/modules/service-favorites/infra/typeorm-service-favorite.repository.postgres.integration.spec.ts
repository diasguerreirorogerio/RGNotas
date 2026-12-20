import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import type { EntityManager } from 'typeorm';
import { TypeormNfeStock } from '@/modules/nfe/infra/typeorm-nfe-stock';
import type { NfeDocumentProps } from '@/modules/nfe/domain/nfe-document';
import type { NfeStatus } from '@/modules/nfe/domain/nfe-status';
import { TypeOrmProductStructureRepository } from './typeorm-product-structure.repository';
import { TypeOrmServiceFavoriteRepository } from './typeorm-service-favorite.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `sfav_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyB = randomUUID(),
  companyC = randomUUID();

const input = {
  label: 'Mensalidade',
  description: 'Consultoria mensal',
  serviceCode: '010101',
  amountCents: 15000,
  municipalityCode: '3550308',
};

describePostgres('TypeOrmServiceFavoriteRepository (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repository: TypeOrmServiceFavoriteRepository;
  const table = (name: string) => `"${schema}"."${name}"`;

  beforeAll(async () => {
    admin = new DataSource(
      createTypeOrmOptions({ url: url!, schema, ssl: false, logging: false }),
    );
    await admin.initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.runMigrations();
    await admin.query(`INSERT INTO ${table('tenants')} (id) VALUES ($1),($2)`, [
      tenantA,
      tenantB,
    ]);
    await admin.query(
      `INSERT INTO ${table('nfse_companies')} (id,tenant_id,legal_name,tax_id,environment) VALUES ($1,$2,'Fixture','11222333000181','test'),($3,$4,'Other','11222333000182','test')`,
      [companyA, tenantA, companyB, tenantB],
    );
    const password = randomBytes(24).toString('hex');
    await admin.query(
      `CREATE ROLE "${role}" LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOINHERIT`,
    );
    const [owner]: Array<{ role: string }> = await admin.query(
      'SELECT current_user AS role',
    );
    for (let index = 0; index < 2; index++)
      execFileSync(
        'psql',
        [
          url!,
          '-w',
          '-v',
          `runtime_role=${role}`,
          '-v',
          `migration_role=${owner.role}`,
          '-v',
          `app_schema=${schema}`,
          '-f',
          resolve(process.cwd(), 'scripts/provision-runtime-role.sql'),
        ],
        { stdio: 'pipe' },
      );
    const runtimeUrl = new URL(url!);
    runtimeUrl.username = role;
    runtimeUrl.password = password;
    const options = createTypeOrmOptions({
      url: runtimeUrl.toString(),
      schema,
      ssl: false,
      logging: false,
    });
    runtime = new DataSource({
      ...options,
      extra: { ...options.extra, max: 1 },
    });
    await runtime.initialize();
    installRlsConnectionScope(runtime);
    await new RlsConnectionScopeService(runtime).onModuleInit();
    repository = new TypeOrmServiceFavoriteRepository(runtime);
  }, 60000);

  afterEach(async () => {
    await admin.query(`DELETE FROM ${table('product_stock_movements')}`);
    await admin.query(`DELETE FROM ${table('service_favorites')}`);
    await admin.query(`DELETE FROM ${table('nfse_companies')} WHERE id = $1`, [
      companyC,
    ]);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('creates, lists and deletes a favorite', async () => {
    const created = await repository.create(companyA, tenantA, input);
    expect(created).toMatchObject({
      ...input,
      tenantId: tenantA,
      companyId: companyA,
    });
    await expect(repository.list(companyA, tenantA)).resolves.toEqual([
      created,
    ]);
    await expect(
      repository.delete(created.id, companyA, tenantA),
    ).resolves.toBe(true);
    await expect(repository.list(companyA, tenantA)).resolves.toEqual([]);
  });

  it('never shows or removes another tenant favorite', async () => {
    const mine = await repository.create(companyA, tenantA, input);
    await repository.create(companyB, tenantB, { ...input, label: 'Outra' });

    expect(await repository.list(companyA, tenantA)).toHaveLength(1);
    // The same company id read as another tenant sees nothing (RLS plus predicate).
    await expect(repository.list(companyA, tenantB)).resolves.toEqual([]);
    await expect(repository.delete(mine.id, companyA, tenantB)).resolves.toBe(
      false,
    );
    await expect(repository.list(companyA, tenantA)).resolves.toEqual([mine]);
  });

  const product = {
    kind: 'product' as const,
    label: 'Camiseta algodão',
    description: 'Camiseta algodão',
    code: 'CAM-1',
    ncm: '61091000',
    cfop: '5102',
    unit: 'UN',
    unitPrice: 49.9,
  };

  it('keeps services and products apart, and the same product description updates it', async () => {
    const service = await repository.create(companyA, tenantA, input);
    const first = await repository.create(companyA, tenantA, product);
    expect(first).toMatchObject({
      kind: 'product',
      serviceCode: null,
      ncm: '61091000',
      unitPrice: 49.9,
      code: 'CAM-1',
      unit: 'UN',
    });
    const again = await repository.create(companyA, tenantA, {
      ...product,
      description: 'CAMISETA ALGODÃO',
      unitPrice: 59.9,
      csosn: '102',
    });
    expect(again.id).toBe(first.id);
    expect(again).toMatchObject({ unitPrice: 59.9, csosn: '102' });
    await expect(
      repository.list(companyA, tenantA, 'product'),
    ).resolves.toEqual([again]);
    await expect(repository.list(companyA, tenantA)).resolves.toEqual([
      service,
    ]);
    // The same description in another company is another product.
    await admin.query(
      `INSERT INTO ${table('nfse_companies')} (id,tenant_id,legal_name,tax_id,environment) VALUES ($1,$2,'Third','11222333000183','test')`,
      [companyC, tenantA],
    );
    const other = await repository.create(companyC, tenantA, product);
    expect(other.id).not.toBe(first.id);
    await expect(repository.delete(first.id, companyA, tenantA)).resolves.toBe(
      true,
    );
  });

  it('saves many products in one go, telling new ones from updated ones, all or none', async () => {
    await repository.create(companyA, tenantA, product);
    await expect(
      repository.saveProducts(companyA, tenantA, [
        { ...product, description: 'camiseta ALGODÃO', unitPrice: 39.9 },
        { ...product, description: 'Boné', code: 'BON-1' },
      ]),
    ).resolves.toEqual({ created: 1, updated: 1 });
    const saved = await repository.list(companyA, tenantA, 'product');
    expect(saved.map((p) => [p.description, p.unitPrice])).toEqual([
      ['Boné', 49.9],
      ['Camiseta algodão', 39.9],
    ]);
    // A row the database refuses undoes the whole batch.
    await expect(
      repository.saveProducts(companyA, tenantA, [
        { ...product, description: 'Meia' },
        { ...product, description: 'Calça', ncm: '123456789' },
      ]),
    ).rejects.toThrow();
    await expect(
      repository.list(companyA, tenantA, 'product'),
    ).resolves.toHaveLength(2);
    await expect(
      repository.list(companyA, tenantB, 'product'),
    ).resolves.toEqual([]);
  });

  it('keeps the unit cost: an import without it never erases it, and it can be set by hand', async () => {
    const first = await repository.create(companyA, tenantA, {
      ...product,
      costPrice: 21.35,
    });
    expect(first.costPrice).toBe(21.35);
    // Saving again without a cost (the note's "Salvar como produto") keeps it.
    const again = await repository.create(companyA, tenantA, {
      ...product,
      unitPrice: 55,
    });
    expect(again).toMatchObject({
      id: first.id,
      unitPrice: 55,
      costPrice: 21.35,
    });
    await repository.saveProducts(companyA, tenantA, [
      { ...product, costPrice: 23.1 },
    ]);
    const priced = await repository.setPricing(first.id, companyA, tenantA, {
      costPrice: null,
      unitPrice: 60,
    });
    expect(priced).toMatchObject({ costPrice: null, unitPrice: 60 });
    const [saved] = await repository.list(companyA, tenantA, 'product');
    expect(saved).toMatchObject({ costPrice: null, unitPrice: 60 });
    // Another tenant cannot change it, and a service is not a product.
    await expect(
      repository.setPricing(first.id, companyA, tenantB, {
        costPrice: 1,
        unitPrice: 1,
      }),
    ).resolves.toBeNull();
    const service = await repository.create(companyA, tenantA, input);
    await expect(
      repository.setPricing(service.id, companyA, tenantA, {
        costPrice: 1,
        unitPrice: 1,
      }),
    ).resolves.toBeNull();
    await expect(
      admin.query(
        `UPDATE ${table('service_favorites')} SET cost_price = -1 WHERE id = $1`,
        [first.id],
      ),
    ).rejects.toThrow(/ck_service_favorites_cost_price/);
  });

  it('never shows or removes a product of another tenant', async () => {
    const mine = await repository.create(companyA, tenantA, product);
    await repository.create(companyB, tenantB, product);
    await expect(
      repository.list(companyA, tenantB, 'product'),
    ).resolves.toEqual([]);
    await expect(repository.delete(mine.id, companyA, tenantB)).resolves.toBe(
      false,
    );
    await expect(
      repository.list(companyA, tenantA, 'product'),
    ).resolves.toEqual([mine]);
  });

  it('counts the stock by hand, adds purchases and keeps every movement', async () => {
    const shirt = await repository.create(companyA, tenantA, product);
    expect(shirt).toMatchObject({ stockQuantity: null, stockMin: null });
    const counted = await repository.adjustStock(shirt.id, companyA, tenantA, {
      quantity: 10,
      min: 3,
      note: 'Contagem',
    });
    expect(counted).toMatchObject({ stockQuantity: 10, stockMin: 3 });
    // Editing the product keeps its stock.
    await repository.create(companyA, tenantA, { ...product, unitPrice: 59.9 });
    await repository.saveProducts(companyA, tenantA, [
      { ...product, stockAdd: 2.5, stockNote: 'Compra: NF-e 77' },
      {
        ...product,
        description: 'Boné',
        stockAdd: 4,
        stockNote: 'Compra: NF-e 77',
      },
    ]);
    const list = await repository.list(companyA, tenantA, 'product');
    expect(list.map((p) => [p.description, p.stockQuantity])).toEqual([
      ['Boné', 4],
      ['Camiseta algodão', 12.5],
    ]);
    const moves = await repository.stockMovements(
      shirt.id,
      companyA,
      tenantA,
      10,
    );
    expect(
      moves?.map((m) => [m.kind, m.quantity, m.balanceAfter, m.note]),
    ).toEqual([
      ['purchase', 2.5, 12.5, 'Compra: NF-e 77'],
      ['adjustment', 10, 10, 'Contagem'],
    ]);
    await repository.adjustStock(shirt.id, companyA, tenantA, {
      quantity: 12.5,
      min: 3,
      note: null,
    });
    // The same count leaves no movement; null stops tracking.
    await expect(
      repository.stockMovements(shirt.id, companyA, tenantA, 10),
    ).resolves.toHaveLength(2);
    await expect(
      repository.adjustStock(shirt.id, companyA, tenantA, {
        quantity: null,
        min: 3,
        note: null,
      }),
    ).resolves.toMatchObject({ stockQuantity: null, stockMin: null });
    await expect(
      repository.adjustStock(shirt.id, companyA, tenantB, {
        quantity: 1,
        min: null,
        note: null,
      }),
    ).resolves.toBeNull();
    await expect(
      repository.stockMovements(shirt.id, companyA, tenantB, 10),
    ).resolves.toBeNull();
  });

  it('reads the stock as it was at the end of a day, from the movements', async () => {
    const shirt = await repository.create(companyA, tenantA, product);
    const cap = await repository.create(companyA, tenantA, {
      ...product,
      description: 'Boné',
    });
    await repository.create(companyA, tenantA, {
      ...product,
      description: 'Meia',
    });
    await repository.adjustStock(shirt.id, companyA, tenantA, {
      quantity: 10,
      min: null,
      note: null,
    });
    await admin.query(
      `UPDATE ${table('product_stock_movements')} SET created_at = '2025-12-20T12:00:00Z' WHERE product_id = $1`,
      [shirt.id],
    );
    await repository.adjustStock(shirt.id, companyA, tenantA, {
      quantity: 7,
      min: null,
      note: null,
    });
    await repository.adjustStock(cap.id, companyA, tenantA, {
      quantity: 3,
      min: null,
      note: null,
    });
    const endOf2025 = new Date('2026-01-01T03:00:00Z');
    const then = await repository.stockAt(companyA, tenantA, endOf2025);
    expect(then.map((s) => [s.product.description, s.quantity])).toEqual([
      ['Camiseta algodão', 10],
    ]);
    const now = await repository.stockAt(
      companyA,
      tenantA,
      new Date(Date.now() + 60_000),
    );
    expect(now.map((s) => [s.product.description, s.quantity])).toEqual([
      ['Boné', 3],
      ['Camiseta algodão', 7],
    ]);
    // Another tenant reads nothing; a product no longer tracked leaves the list.
    await expect(
      repository.stockAt(companyA, tenantB, endOf2025),
    ).resolves.toEqual([]);
    await repository.adjustStock(shirt.id, companyA, tenantA, {
      quantity: null,
      min: null,
      note: null,
    });
    await expect(
      repository.stockAt(companyA, tenantA, endOf2025),
    ).resolves.toEqual([]);
  });

  it('takes the items of an authorized note out once and gives them back when it is cancelled', async () => {
    const shirt = await repository.create(companyA, tenantA, {
      ...product,
      code: 'CAM-1',
    });
    const cap = await repository.create(companyA, tenantA, {
      ...product,
      description: 'Boné',
      code: '',
      gtin: '7891234567895',
    });
    await repository.create(companyA, tenantA, {
      ...product,
      description: 'Meia',
    });
    await repository.adjustStock(shirt.id, companyA, tenantA, {
      quantity: 10,
      min: 8,
      note: null,
    });
    await repository.adjustStock(cap.id, companyA, tenantA, {
      quantity: 5,
      min: null,
      note: null,
    });
    let current: EntityManager = runtime.manager;
    const stock = new TypeormNfeStock({ manager: () => current } as never);
    const item = (
      nItem: number,
      code: string,
      gtin: string | null,
      description: string,
      quantity: string,
    ) =>
      ({
        nItem,
        code,
        gtin,
        description,
        quantity,
      }) as NfeDocumentProps['items'][number];
    const note = {
      id: randomUUID(),
      tenantId: tenantA,
      companyId: companyA,
      model: 65,
      number: 42,
      items: [
        item(1, 'CAM-1', null, 'Outra descrição', '3'),
        item(2, '2', '7891234567895', 'Boné azul', '1.5'),
        // Meia is not tracked: nothing happens to it.
        item(3, '3', null, 'meia', '1'),
      ],
    } as unknown as NfeDocumentProps;
    const settle = (to: NfeStatus) =>
      runWithTenant(tenantA, () =>
        runtime.transaction(async (manager) => {
          current = manager;
          await stock.settle(note, to);
        }),
      );
    const levels = async () =>
      (await repository.list(companyA, tenantA, 'product')).map((p) => [
        p.description,
        p.stockQuantity,
      ]);

    await settle('contingency_pending');
    await settle('authorized');
    expect(await levels()).toEqual([
      ['Boné', 3.5],
      ['Camiseta algodão', 7],
      ['Meia', null],
    ]);
    await settle('cancelled');
    await settle('cancelled');
    expect(await levels()).toEqual([
      ['Boné', 5],
      ['Camiseta algodão', 10],
      ['Meia', null],
    ]);
    const moves = await repository.stockMovements(
      shirt.id,
      companyA,
      tenantA,
      10,
    );
    expect(
      moves?.map((m) => [
        m.kind,
        m.quantity,
        m.balanceAfter,
        m.nfeDocumentId,
        m.note,
      ]),
    ).toEqual([
      ['sale_reversal', 3, 10, note.id, 'NFC-e 42 cancelada ou recusada'],
      ['sale', -3, 7, note.id, 'NFC-e 42'],
      ['adjustment', 10, 10, null, null],
    ]);
    // A broken note never aborts the transaction it runs in.
    const broken = {
      ...note,
      id: randomUUID(),
      items: [item(1, 'CAM-1', null, 'x', 'abc')],
    } as unknown as NfeDocumentProps;
    await runWithTenant(tenantA, () =>
      runtime.transaction(async (manager) => {
        current = manager;
        await stock.settle(broken, 'authorized');
        await manager.query('SELECT 1');
      }),
    );
    expect(await levels()).toContainEqual(['Camiseta algodão', 10]);
  });

  it('puts back the goods of a devolução and moves nothing for a complementar', async () => {
    const shirt = await repository.create(companyA, tenantA, {
      ...product,
      code: 'CAM-9',
      description: 'Camiseta devolvida',
    });
    await repository.adjustStock(shirt.id, companyA, tenantA, {
      quantity: 4,
      min: null,
      note: null,
    });
    let current: EntityManager = runtime.manager;
    const stock = new TypeormNfeStock({ manager: () => current } as never);
    const items = [
      {
        nItem: 1,
        code: 'CAM-9',
        gtin: null,
        description: 'Camiseta',
        quantity: '2',
      },
    ] as NfeDocumentProps['items'];
    const back = {
      id: randomUUID(),
      tenantId: tenantA,
      companyId: companyA,
      model: 55,
      number: 7,
      tpNf: 0,
      finNfe: 4,
      items,
    } as unknown as NfeDocumentProps;
    const complement = {
      ...back,
      id: randomUUID(),
      number: 8,
      tpNf: 1,
      finNfe: 2,
    } as unknown as NfeDocumentProps;
    const settle = (note: NfeDocumentProps, to: NfeStatus) =>
      runWithTenant(tenantA, () =>
        runtime.transaction(async (manager) => {
          current = manager;
          await stock.settle(note, to);
        }),
      );
    const level = async () =>
      (await repository.list(companyA, tenantA, 'product')).find(
        (p) => p.id === shirt.id,
      )?.stockQuantity;

    await settle(back, 'authorized');
    await settle(back, 'authorized');
    expect(await level()).toBe(6);
    await settle(complement, 'authorized');
    expect(await level()).toBe(6);
    await settle(back, 'cancelled');
    expect(await level()).toBe(4);
    const moves = await repository.stockMovements(
      shirt.id,
      companyA,
      tenantA,
      10,
    );
    expect(moves?.map((m) => [m.kind, m.quantity, m.note])).toEqual([
      ['sale', -2, 'NF-e de devolução 7 cancelada ou recusada'],
      ['sale_reversal', 2, 'NF-e de devolução 7'],
      ['adjustment', 4, null],
    ]);
  });

  it('links the variations of a grid and takes the products of a kit out of the stock', async () => {
    const structures = new TypeOrmProductStructureRepository(runtime);
    const shirt = await repository.create(companyA, tenantA, {
      ...product,
      code: 'GRD',
      description: 'Camiseta grade',
    });
    const variants = await structures.createVariants(shirt, [
      { label: 'P', description: 'Camiseta grade P', code: 'GRD-01' },
      { label: 'M', description: 'Camiseta grade M', code: 'GRD-02' },
    ]);
    // A grid made again links the same products instead of repeating them.
    const again = await structures.createVariants(shirt, [
      { label: 'P', description: 'camiseta grade p', code: 'X' },
    ]);
    expect(again[0].id).toBe(variants[0].id);
    const listed = await repository.list(companyA, tenantA, 'product');
    expect(
      listed
        .filter((p) => p.description.startsWith('Camiseta grade '))
        .map((p) => [p.description, p.code, p.ncm, p.unitPrice]),
    ).toEqual([
      ['Camiseta grade M', 'GRD-02', '61091000', 49.9],
      ['Camiseta grade P', 'GRD-01', '61091000', 49.9],
    ]);

    const mug = await repository.create(companyA, tenantA, {
      ...product,
      code: 'CAN',
      description: 'Caneca',
    });
    const kit = await repository.create(companyA, tenantA, {
      ...product,
      code: 'KIT-1',
      description: 'Kit presente',
    });
    for (const [id, quantity] of [
      [variants[0].id, 10],
      [mug.id, 6],
    ] as const)
      await repository.adjustStock(id, companyA, tenantA, {
        quantity,
        min: null,
        note: null,
      });
    await structures.setKit(kit.id, companyA, tenantA, [
      { componentId: variants[0].id, quantity: 1 },
      { componentId: mug.id, quantity: 2 },
    ]);
    const shape = await structures.structure(companyA, tenantA);
    expect(shape.variants.map((v) => [v.variantOf, v.variant])).toEqual([
      [shirt.id, 'P'],
      [shirt.id, 'M'],
    ]);
    expect(shape.kits.map((k) => [k.componentId, k.quantity])).toEqual([
      [variants[0].id, 1],
      [mug.id, 2],
    ]);
    // Another tenant sees none of it.
    await expect(structures.structure(companyB, tenantB)).resolves.toEqual({
      variants: [],
      kits: [],
    });

    let current: EntityManager = runtime.manager;
    const stock = new TypeormNfeStock({ manager: () => current } as never);
    const note = {
      id: randomUUID(),
      tenantId: tenantA,
      companyId: companyA,
      model: 65,
      number: 90,
      tpNf: 1,
      finNfe: 1,
      items: [
        {
          nItem: 1,
          code: 'KIT-1',
          gtin: null,
          description: 'Kit presente',
          quantity: '2',
        },
      ],
    } as unknown as NfeDocumentProps;
    const settle = (to: NfeStatus) =>
      runWithTenant(tenantA, () =>
        runtime.transaction(async (manager) => {
          current = manager;
          await stock.settle(note, to);
        }),
      );
    const level = async (id: string) =>
      (await repository.list(companyA, tenantA, 'product')).find(
        (p) => p.id === id,
      )?.stockQuantity;

    await settle('authorized');
    await settle('authorized');
    expect(await level(variants[0].id)).toBe(8);
    expect(await level(mug.id)).toBe(2);
    expect(await level(kit.id)).toBeNull();
    await settle('cancelled');
    expect(await level(variants[0].id)).toBe(10);
    expect(await level(mug.id)).toBe(6);
    const moves = await repository.stockMovements(
      mug.id,
      companyA,
      tenantA,
      10,
    );
    expect(moves?.map((m) => [m.kind, m.quantity, m.note])).toEqual([
      ['sale_reversal', 4, 'NFC-e 90 cancelada ou recusada'],
      ['sale', -4, 'NFC-e 90'],
      ['adjustment', 6, null],
    ]);
    await structures.setKit(kit.id, companyA, tenantA, []);
    await expect(
      structures.structure(companyA, tenantA),
    ).resolves.toMatchObject({ kits: [] });
  });

  it('rejects raw SQL that reads or writes across tenants through the runtime role', async () => {
    await repository.create(companyB, tenantB, input);
    await runWithTenant(tenantA, async () => {
      const rows: unknown[] = await runtime.query(
        `SELECT id FROM ${table('service_favorites')}`,
      );
      expect(rows).toEqual([]);
      await expect(
        runtime.query(
          `INSERT INTO ${table('service_favorites')} (tenant_id,company_id,label,description,service_code) VALUES ($1,$2,'x','x','010101')`,
          [tenantB, companyB],
        ),
      ).rejects.toMatchObject({ driverError: { code: '42501' } });
    });
  });
});
