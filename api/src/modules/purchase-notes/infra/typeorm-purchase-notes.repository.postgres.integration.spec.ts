import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import {
  KEY_A,
  KEY_B,
  procEventoNFe,
  procNFe,
  resEvento,
  resNFe,
} from '../../../../test/fixtures/nfe/distribution';
import {
  readEvent,
  readResNFe,
  summaryOfProcNFe,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import type { NoteScope } from '../domain/purchase-note';
import { TypeormPurchaseNotesRepository } from './typeorm-purchase-notes.repository';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('RLS integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `pnotes_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;
const tenantA = randomUUID(),
  tenantB = randomUUID();
const companyA = randomUUID(),
  companyB = randomUUID();
describePostgres('Purchase notes (RLS integration)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let repo: TypeormPurchaseNotesRepository;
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
      `INSERT INTO ${table('nfse_companies')} (id,tenant_id,legal_name,trade_name,tax_id,environment) VALUES ($1,$2,'Fixture Ltda','Padaria Boa','11222333000181','test'),($3,$4,'Other','','11222333000182','test')`,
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
    repo = new TypeormPurchaseNotesRepository(runtime);
  }, 60000);

  afterEach(async () => {
    await admin.query(`DELETE FROM ${table('purchase_notes')}`);
    await admin.query(`DELETE FROM ${table('purchase_note_sync_states')}`);
    await admin.query(`DELETE FROM ${table('purchase_note_events')}`);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  const scopeA: NoteScope = {
    tenantId: tenantA,
    environment: 'test',
    companyId: companyA,
  };
  const scopeB: NoteScope = {
    tenantId: tenantB,
    environment: 'test',
    companyId: companyB,
  };

  it('keeps the summary, adds the full XML later and never undoes a cancellation', async () => {
    await repo.upsert(scopeA, readResNFe(resNFe())!, '000000000000001', null);
    const first = await repo.list({
      ...scopeA,
      page: 1,
      pageSize: 10,
    });
    expect(first.total).toBe(1);
    let items = first.items;
    expect(items[0]).toMatchObject({
      accessKey: KEY_A,
      issuerName: 'Fornecedor Atacado & Cia',
      totalAmount: '273.33',
      status: 'authorized',
      hasFullXml: false,
      nsu: '000000000000001',
    });
    await repo.markCancelled(scopeA, KEY_A);
    await repo.upsert(scopeA, summaryOfProcNFe(procNFe())!, null, procNFe());
    ({ items } = await repo.list({ ...scopeA, page: 1, pageSize: 10 }));
    expect(items[0]).toMatchObject({ status: 'cancelled', hasFullXml: true });
    await expect(repo.fullXml(scopeA, items[0].id)).resolves.toContain(
      '<nfeProc',
    );
  });

  it('a note and a sync state of one tenant are invisible to the other', async () => {
    await repo.upsert(scopeA, readResNFe(resNFe({ key: KEY_B }))!, null, null);
    const [note] = (await repo.list({ ...scopeA, page: 1, pageSize: 10 }))
      .items;
    await expect(
      repo.find({ ...scopeB, companyId: companyA }, note.id),
    ).resolves.toBeNull();
    expect(
      (
        await repo.list({
          ...scopeB,
          companyId: companyA,
          page: 1,
          pageSize: 10,
        })
      ).total,
    ).toBe(0);
    const [visible]: Array<{ n: number }> = await admin.query(
      `SELECT count(*)::int AS n FROM ${table('purchase_notes')}`,
    );
    expect(visible.n).toBe(1);
  });

  it('saves the sync state per company and lists the due ones with automatic search', async () => {
    const now = new Date('2026-12-17T13:00:00Z');
    await expect(repo.syncState(scopeA)).resolves.toMatchObject({
      lastNsu: '000000000000000',
      autoSync: false,
    });
    await repo.saveSyncState(scopeA, {
      autoSync: true,
      lastNsu: '000000000000042',
    });
    await expect(repo.dueForAutoSync(tenantA, now)).resolves.toEqual([scopeA]);
    await repo.saveSyncState(scopeA, {
      nextAllowedAt: new Date(now.getTime() + 60_000),
      lastResult: 'empty',
    });
    await expect(repo.dueForAutoSync(tenantA, now)).resolves.toEqual([]);
    await expect(repo.syncState(scopeA)).resolves.toMatchObject({
      lastNsu: '000000000000042',
      autoSync: true,
      lastResult: 'empty',
    });
    await expect(repo.dueForAutoSync(tenantB, now)).resolves.toEqual([]);
  });

  it('records the ciência and the import (stock once)', async () => {
    await repo.upsert(scopeA, summaryOfProcNFe(procNFe())!, null, procNFe());
    const [note] = (await repo.list({ ...scopeA, page: 1, pageSize: 10 }))
      .items;
    await repo.markAwareness(scopeA, note.id, '891260000000001');
    await repo.markImported(scopeA, note.id, true);
    const after = await repo.find(scopeA, note.id);
    expect(after?.awarenessSentAt).toBeInstanceOf(Date);
    expect(after?.importedAt).toBeInstanceOf(Date);
    expect(after?.stockAddedAt).toBeInstanceOf(Date);
  });

  it('records one conclusive answer per note, with its reason', async () => {
    await repo.upsert(scopeA, summaryOfProcNFe(procNFe())!, null, procNFe());
    const [note] = (await repo.list({ ...scopeA, page: 1, pageSize: 10 }))
      .items;
    expect(note.manifestation).toBeNull();
    expect(
      await repo.markManifestation(scopeB, note.id, {
        kind: 'confirmed',
        reason: null,
        protocol: null,
      }),
    ).toBe(false);
    expect(
      await repo.markManifestation(scopeA, note.id, {
        kind: 'not_done',
        reason: 'Pedido cancelado antes da entrega',
        protocol: '891260000000002',
      }),
    ).toBe(true);
    expect(
      await repo.markManifestation(scopeA, note.id, {
        kind: 'confirmed',
        reason: null,
        protocol: null,
      }),
    ).toBe(false);
    const after = await repo.find(scopeA, note.id);
    expect(after).toMatchObject({
      manifestation: 'not_done',
      manifestationReason: 'Pedido cancelado antes da entrega',
    });
    expect(after?.manifestationAt).toBeInstanceOf(Date);
  });

  it('keeps each event once; the full one replaces the summary, never the other way', async () => {
    await repo.saveEvent(
      scopeA,
      readEvent(resEvento(KEY_A, '110110'))!,
      '000000000000002',
      resEvento(KEY_A, '110110'),
    );
    await repo.saveEvent(
      scopeA,
      readEvent(procEventoNFe(KEY_A))!,
      '000000000000003',
      procEventoNFe(KEY_A),
    );
    await repo.saveEvent(
      scopeA,
      readEvent(resEvento(KEY_A, '110110'))!,
      '000000000000004',
      resEvento(KEY_A, '110110'),
    );
    const events = await repo.events(scopeA, KEY_A);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventType: '110110',
      sequence: 1,
      nsu: '000000000000002',
      full: true,
      description: 'Carta de Correcao',
      detail: 'Corrigir o endereço de entrega para a Rua B, 100',
      protocol: '135260000001000',
      authorTaxId: '11222333000181',
    });
    expect(events[0].occurredAt).toBeInstanceOf(Date);
    const file = await repo.eventXml(scopeA, events[0].id);
    expect(file?.xml).toContain('<procEventoNFe');
  });

  it('an event of one tenant is invisible to the other', async () => {
    await repo.saveEvent(
      scopeA,
      readEvent(resEvento(KEY_A))!,
      null,
      resEvento(KEY_A),
    );
    const [event] = await repo.events(scopeA, KEY_A);
    await expect(
      repo.eventXml({ ...scopeB, companyId: companyA }, event.id),
    ).resolves.toBeNull();
    await expect(
      repo.events({ ...scopeB, companyId: companyA }, KEY_A),
    ).resolves.toEqual([]);
  });

  it('selects the notes of a period or the marked ones, of this company only', async () => {
    await repo.upsert(scopeA, readResNFe(resNFe())!, null, null);
    await repo.upsert(
      scopeA,
      summaryOfProcNFe(procNFe({ key: KEY_B }))!,
      null,
      procNFe({ key: KEY_B }),
    );
    const december = {
      from: new Date('2026-12-01T03:00:00Z'),
      to: new Date('2027-01-01T03:00:00Z'),
    };
    const notes = await repo.select(scopeA, december, 10);
    expect(notes.map((n) => n.accessKey).sort()).toEqual([KEY_A, KEY_B].sort());
    await expect(repo.select(scopeA, december, 1)).resolves.toHaveLength(1);
    await expect(
      repo.select(
        scopeA,
        {
          from: new Date('2025-01-01T03:00:00Z'),
          to: new Date('2025-02-01T03:00:00Z'),
        },
        10,
      ),
    ).resolves.toEqual([]);
    const [marked] = await repo.select(scopeA, { ids: [notes[1].id] }, 10);
    expect(marked.id).toBe(notes[1].id);
    await expect(
      repo.select(
        { ...scopeB, companyId: companyA },
        { ids: [notes[1].id] },
        10,
      ),
    ).resolves.toEqual([]);
  });

  it('queues notes without the full XML, counts tries and leaves the queue when the XML arrives', async () => {
    await repo.upsert(scopeA, readResNFe(resNFe())!, null, null);
    await repo.upsert(scopeA, readResNFe(resNFe({ key: KEY_B }))!, null, null);
    await repo.markCancelled(scopeA, KEY_B);
    const all = (await repo.list({ ...scopeA, page: 1, pageSize: 10 })).items;
    const queued = await repo.queueXmlRequests(scopeA, {
      ids: all.map((n) => n.id),
    });
    expect(queued).toHaveLength(1);
    await expect(repo.scopesWithXmlQueue(tenantA)).resolves.toEqual([scopeA]);
    await expect(repo.scopesWithXmlQueue(tenantB)).resolves.toEqual([]);
    const [next] = await repo.nextQueued(scopeA, 10);
    expect(next).toMatchObject({ accessKey: KEY_A, attempts: 0 });
    await repo.markQueueAttempt(scopeA, next.id, 'ainda não', false);
    await expect(repo.nextQueued(scopeA, 10)).resolves.toEqual([
      expect.objectContaining({ attempts: 1 }),
    ]);
    await repo.upsert(scopeA, summaryOfProcNFe(procNFe())!, null, procNFe());
    await expect(repo.nextQueued(scopeA, 10)).resolves.toEqual([]);
    expect(await repo.find(scopeA, next.id)).toMatchObject({
      hasFullXml: true,
      xmlRequestedAt: null,
      xmlRequestError: null,
    });
    // Queued by key for the automatic option.
    await repo.upsert(scopeA, readResNFe(resNFe({ key: KEY_B }))!, null, null);
    await expect(
      repo.queueXmlRequests(scopeA, { accessKeys: [KEY_B] }),
    ).resolves.toEqual([]);
  });

  it('gives 20 key queries per hour per company, then the window opens again', async () => {
    const now = new Date('2026-12-19T10:00:00Z');
    for (let i = 0; i < 20; i++)
      await expect(repo.takeKeyQuery(scopeA, now, 20)).resolves.toEqual({
        allowed: true,
        retryAt: null,
      });
    await expect(repo.takeKeyQuery(scopeA, now, 20)).resolves.toEqual({
      allowed: false,
      retryAt: new Date('2026-12-19T11:00:00Z'),
    });
    await expect(repo.takeKeyQuery(scopeB, now, 20)).resolves.toMatchObject({
      allowed: true,
    });
    await expect(
      repo.takeKeyQuery(scopeA, new Date('2026-12-19T11:00:01Z'), 20),
    ).resolves.toMatchObject({ allowed: true });
    await expect(repo.syncState(scopeA)).resolves.toMatchObject({
      autoSync: false,
      autoRequestXml: false,
    });
  });
});
