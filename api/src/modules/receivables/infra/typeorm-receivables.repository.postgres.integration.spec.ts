import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import type { NewReceivable } from '../domain/receivable';
import { TypeormBillableDocumentReader } from './typeorm-billable-document.reader';
import { TypeormReceivablesRepository } from './typeorm-receivables.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `recv_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyB = randomUUID();
const invoiceA = randomUUID(),
  nfceA = randomUUID(),
  invoiceB = randomUUID();

describePostgres('Receivables (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: TypeormReceivablesRepository;
  let reader: TypeormBillableDocumentReader;
  const table = (name: string) => `"${schema}"."${name}"`;

  const receivable = (over: Partial<NewReceivable> = {}): NewReceivable => ({
    tenantId: tenantA,
    environment: 'test',
    companyId: companyA,
    documentType: 'nfse',
    documentId: invoiceA,
    documentNumber: '12',
    amountCents: 12000,
    dueDate: '2026-12-13',
    customerName: 'Maria',
    customerEmail: 'maria@example.com',
    pix: {
      correlationId: `nfcob-${randomUUID()}`,
      brCode: '000201PIX',
      qrCodeImage: 'https://qr.example/1.png',
      paymentLink: 'https://pay.example/1',
      expiresAt: new Date('2026-12-14T02:59:59Z'),
    },
    ...over,
  });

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
      `INSERT INTO ${table('nfse_companies')} (id,tenant_id,legal_name,trade_name,tax_id,environment) VALUES ($1,$2,'Fixture Ltda','Padaria Boa','11222333000181','test'),($3,$4,'Other','','11222333000182','test')`,
      [companyA, tenantA, companyB, tenantB],
    );
    await admin.query(
      `INSERT INTO ${table('nfse_invoices')} (id,company_id,tenant_id,status,customer_snapshot,service_snapshot,tax_snapshot,amount,competence_date,nfse_number,environment)
       VALUES ($1,$2,$3,'authorized',$4,$5,'{}',150.00,'2026-12-01',12,'test'),
              ($6,$7,$8,'authorized','{}',$5,'{}',99.00,'2026-12-01',3,'test')`,
      [
        invoiceA,
        companyA,
        tenantA,
        JSON.stringify({
          name: 'Maria Souza',
          taxId: '12345678909',
          email: 'maria@example.com',
        }),
        JSON.stringify({ description: 'Consultoria', discount: 30 }),
        invoiceB,
        companyB,
        tenantB,
      ],
    );
    await admin.query(
      `INSERT INTO ${table('nfe_documents')} (id,tenant_id,company_id,environment,model,status,series,number,nat_op,id_dest,totals,payment,recipient,idempotency_key,request_hash)
       VALUES ($1,$2,$3,'test',65,'authorized',1,77,'Venda',1,$4,'{}',$5,'k1',$6)`,
      [
        nfceA,
        tenantA,
        companyA,
        JSON.stringify({ vNF: '45.90' }),
        JSON.stringify({ name: 'João', taxId: '98765432100' }),
        'a'.repeat(64),
      ],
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
    repo = new TypeormReceivablesRepository(runtime);
    reader = new TypeormBillableDocumentReader(runtime);
  }, 60000);

  afterEach(async () => {
    await admin.query(`DELETE FROM ${table('invoice_receivables')}`);
    await admin.query(`DELETE FROM ${table('tenant_pix_accounts')}`);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('reads an NFS-e (amount less discount) and an NFC-e (vNF), only in their tenant', async () => {
    await expect(reader.find(invoiceA, tenantA, 'test')).resolves.toMatchObject(
      {
        type: 'nfse',
        companyName: 'Padaria Boa',
        status: 'authorized',
        number: '12',
        totalCents: 12000,
        customer: {
          name: 'Maria Souza',
          taxId: '12345678909',
          email: 'maria@example.com',
        },
      },
    );
    await expect(reader.find(nfceA, tenantA, 'test')).resolves.toMatchObject({
      type: 'nfce',
      number: '77',
      totalCents: 4590,
      customer: { name: 'João', taxId: '98765432100', email: null },
    });
    await expect(reader.find(invoiceB, tenantA, 'test')).resolves.toBeNull();
    await expect(reader.find(invoiceA, tenantA, 'live')).resolves.toBeNull();
  });

  it('keeps one open charge per note, marks it paid once and finds it by correlation id', async () => {
    const created = await repo.create(receivable());
    expect(created).toMatchObject({
      status: 'open',
      amountCents: 12000,
      dueDate: '2026-12-13',
    });
    await expect(repo.create(receivable())).rejects.toThrow();
    await expect(
      repo.openFor(tenantA, 'nfse', invoiceA),
    ).resolves.toMatchObject({ id: created.id });
    await expect(
      repo.byCorrelationId(created.pix!.correlationId),
    ).resolves.toMatchObject({
      id: created.id,
      tenantId: tenantA,
    });
    const paidAt = new Date('2026-12-11T15:00:00Z');
    await expect(
      repo.markPaid(created.id, tenantA, paidAt, 'pix'),
    ).resolves.toBe(true);
    await expect(
      repo.markPaid(created.id, tenantA, paidAt, 'pix'),
    ).resolves.toBe(false);
    await expect(repo.cancel(created.id, tenantA)).resolves.toBe(false);
    await expect(repo.openFor(tenantA, 'nfse', invoiceA)).resolves.toBeNull();
    await expect(
      repo.latestFor(tenantA, 'nfse', invoiceA),
    ).resolves.toMatchObject({
      status: 'paid',
      paidVia: 'pix',
      paidAt,
    });
    // A paid note can be charged again (e.g. the rest of the amount).
    const again = await repo.create(receivable());
    await expect(repo.cancel(again.id, tenantA)).resolves.toBe(true);
  });

  it('keeps a boleto, finds it by its custom id and marks it paid by boleto', async () => {
    const customId = 'nfcob-0f0e0d0c-0b0a-4908-8706-050403020100';
    const created = await repo.create({
      ...receivable(),
      pix: null,
      billet: {
        chargeId: 9876543210,
        customId,
        barcode: '23793.38128 60000.000003 00000.000400 1 99990000012000',
        link: 'https://boleto.example/1',
        pdfUrl: 'https://boleto.example/1.pdf',
        notifyTokenHash: 'a'.repeat(64),
      },
    });
    expect(created.billet).toEqual({
      chargeId: 9876543210,
      customId,
      barcode: '23793.38128 60000.000003 00000.000400 1 99990000012000',
      link: 'https://boleto.example/1',
      pdfUrl: 'https://boleto.example/1.pdf',
      notifyTokenHash: 'a'.repeat(64),
    });
    await expect(repo.byBilletCustomId(customId)).resolves.toMatchObject({
      id: created.id,
      tenantId: tenantA,
    });
    await expect(repo.byBilletCustomId('nfcob-other')).resolves.toBeNull();
    await expect(
      repo.markPaid(created.id, tenantA, new Date(), 'boleto'),
    ).resolves.toBe(true);
    await expect(repo.byId(created.id, tenantA)).resolves.toMatchObject({
      status: 'paid',
      paidVia: 'boleto',
    });
  });

  it('does not let a tenant see or change another tenant charge', async () => {
    const created = await repo.create(receivable());
    await expect(repo.openFor(tenantB, 'nfse', invoiceA)).resolves.toBeNull();
    await expect(
      repo.markPaid(created.id, tenantB, new Date(), 'pix'),
    ).resolves.toBe(false);
    await expect(repo.cancel(created.id, tenantB)).resolves.toBe(false);
  });

  it('saves one Pix account per tenant and environment (Woovi, then Efí), and finds it by id for the webhook', async () => {
    const first = await repo.savePixAccount({
      tenantId: tenantA,
      environment: 'test',
      provider: 'woovi',
      appIdEncrypted: 'enc-1',
      webhookTokenHash: 'h1',
      webhookReady: false,
    });
    const second = await repo.savePixAccount({
      tenantId: tenantA,
      environment: 'test',
      provider: 'efi',
      appIdEncrypted: 'enc-2',
      webhookTokenHash: 'h2',
      webhookReady: true,
    });
    expect(second.id).toBe(first.id);
    await expect(repo.pixAccount(tenantA, 'test')).resolves.toMatchObject({
      provider: 'efi',
      appIdEncrypted: 'enc-2',
      webhookReady: true,
    });
    await expect(repo.pixAccount(tenantA, 'live')).resolves.toBeNull();
    await expect(repo.pixAccount(tenantB, 'test')).resolves.toBeNull();
    await expect(repo.pixAccountById(first.id)).resolves.toMatchObject({
      tenantId: tenantA,
      webhookTokenHash: 'h2',
    });
    await repo.deletePixAccount(tenantA, 'test');
    await expect(repo.pixAccount(tenantA, 'test')).resolves.toBeNull();
  });

  it('lists by filter and search with a summary, never across tenants', async () => {
    const late = await repo.create(
      receivable({ dueDate: '2026-12-01', remind: true, pix: null }),
    );
    const soon = await repo.create(
      receivable({
        documentType: 'nfce',
        documentId: nfceA,
        documentNumber: '77',
        customerName: 'João_%',
        amountCents: 4590,
        dueDate: '2026-12-12',
        pix: null,
      }),
    );
    await repo.markPaid(
      late.id,
      tenantA,
      new Date('2026-12-05T15:00:00Z'),
      'manual',
    );
    const later = await repo.create(
      receivable({ dueDate: '2026-12-02', pix: null }),
    );
    const query = {
      today: '2026-12-10',
      limit: 50,
      offset: 0,
    } as const;
    const overdue = await repo.list(tenantA, 'test', {
      ...query,
      filter: 'overdue',
    });
    expect(overdue.items.map((r) => r.id)).toEqual([later.id]);
    const open = await repo.list(tenantA, 'test', { ...query, filter: 'open' });
    expect(open.items.map((r) => r.id)).toEqual([later.id, soon.id]);
    expect(
      (
        await repo.list(tenantA, 'test', {
          ...query,
          filter: 'all',
          search: '_%',
        })
      ).items.map((r) => r.id),
    ).toEqual([soon.id]);
    expect(
      (
        await repo.list(tenantA, 'test', {
          ...query,
          filter: 'all',
          search: '77',
        })
      ).total,
    ).toBe(1);
    const page = await repo.list(tenantA, 'test', {
      ...query,
      filter: 'all',
      limit: 1,
      offset: 1,
    });
    expect(page.total).toBe(3);
    expect(page.items).toHaveLength(1);
    expect(
      (await repo.list(tenantB, 'test', { ...query, filter: 'all' })).total,
    ).toBe(0);
    expect(
      (await repo.list(tenantA, 'live', { ...query, filter: 'all' })).total,
    ).toBe(0);
    await expect(repo.summary(tenantA, 'test', '2026-12-10')).resolves.toEqual({
      open: { count: 2, cents: 16590 },
      overdue: { count: 1, cents: 12000 },
      dueSoon: { count: 1, cents: 4590 },
      paidThisMonth: { count: 1, cents: 12000 },
    });
    await expect(repo.byId(late.id, tenantB)).resolves.toBeNull();
    await expect(repo.byId(late.id, tenantA)).resolves.toMatchObject({
      remind: true,
      reminderStage: 0,
    });
  });

  it('claims each reminder stage once and lists only what can be reminded', async () => {
    const created = await repo.create(
      receivable({ dueDate: '2026-12-11', pix: null }),
    );
    await expect(
      repo.remindable(tenantA, '2026-11-10', '2026-12-11'),
    ).resolves.toEqual([]);
    await expect(repo.setRemind(created.id, tenantB, true)).resolves.toBeNull();
    await expect(
      repo.setRemind(created.id, tenantA, true),
    ).resolves.toMatchObject({ remind: true });
    const due = await repo.remindable(tenantA, '2026-11-10', '2026-12-11');
    expect(due.map((r) => r.id)).toEqual([created.id]);
    await expect(repo.claimReminder(created.id, tenantA, 1)).resolves.toBe(
      true,
    );
    await expect(repo.claimReminder(created.id, tenantA, 1)).resolves.toBe(
      false,
    );
    await expect(repo.claimReminder(created.id, tenantB, 2)).resolves.toBe(
      false,
    );
    await expect(repo.claimReminder(created.id, tenantA, 3)).resolves.toBe(
      true,
    );
    const after = await repo.byId(created.id, tenantA);
    expect(after).toMatchObject({ reminderStage: 3 });
    expect(after!.lastReminderAt).toBeInstanceOf(Date);
    await expect(
      repo.remindable(tenantA, '2026-11-10', '2026-12-11'),
    ).resolves.toEqual([]);
  });
});
