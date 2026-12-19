import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type {
  NoteSummary,
  ReceivedEvent,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  PurchaseNotesRepository,
  type NoteScope,
  type PurchaseNote,
  type PurchaseNoteEvent,
  type PurchaseNoteManifestation,
  type PurchaseNoteQuery,
  type PurchaseNoteSelection,
  type PurchaseNoteStatus,
  type PurchaseNoteSyncState,
  type QueuedNote,
  type SyncResult,
} from '../domain/purchase-note';
import { PurchaseNoteOrmEntity } from './purchase-note.orm-entity';
import { PurchaseNoteEventOrmEntity } from './purchase-note-event.orm-entity';
import { PurchaseNoteSyncStateOrmEntity } from './purchase-note-sync-state.orm-entity';

interface NoteRow {
  id: string;
  tenant_id: string;
  environment: string;
  company_id: string;
  access_key: string;
  nsu: string | null;
  issuer_tax_id: string;
  issuer_name: string;
  issued_at: Date | null;
  total_amount: string;
  status: string;
  has_full_xml: boolean;
  awareness_sent_at: Date | null;
  manifestation: string | null;
  manifestation_at: Date | null;
  manifestation_reason: string | null;
  imported_at: Date | null;
  stock_added_at: Date | null;
  xml_requested_at: Date | null;
  xml_request_error: string | null;
  created_at: Date;
}

interface EventRow {
  id: string;
  access_key: string;
  nsu: string | null;
  event_type: string;
  sequence: number;
  occurred_at: Date | null;
  registered_at: Date | null;
  author_tax_id: string | null;
  author_organ: string | null;
  description: string;
  detail: string | null;
  protocol: string | null;
  full: boolean;
  created_at: Date;
}

const EVENT_COLUMNS = `id, access_key, nsu, event_type, sequence, occurred_at, registered_at, author_tax_id,
  author_organ, description, detail, protocol, "full", created_at`;

interface StateRow {
  company_id: string;
  environment: string;
  last_nsu: string;
  max_nsu: string;
  next_allowed_at: Date | null;
  auto_sync: boolean;
  auto_request_xml: boolean;
  last_synced_at: Date | null;
  last_result: string | null;
  last_message: string | null;
}

function rowsOf<T>(result: T[] | [T[], number]): T[] {
  return result.length === 2 &&
    Array.isArray(result[0]) &&
    typeof result[1] === 'number'
    ? result[0]
    : (result as T[]);
}

const NOTE_COLUMNS = `id, tenant_id, environment, company_id, access_key, nsu, issuer_tax_id, issuer_name,
  issued_at, total_amount, status, full_xml IS NOT NULL AS has_full_xml, awareness_sent_at, manifestation,
  manifestation_at, manifestation_reason, imported_at, stock_added_at, xml_requested_at, xml_request_error,
  created_at`;

const STATE_FIELDS: Record<string, string> = {
  lastNsu: 'last_nsu',
  maxNsu: 'max_nsu',
  nextAllowedAt: 'next_allowed_at',
  autoSync: 'auto_sync',
  autoRequestXml: 'auto_request_xml',
  lastSyncedAt: 'last_synced_at',
  lastResult: 'last_result',
  lastMessage: 'last_message',
};

/** The incoming event replaces the stored one unless only the stored one is the full event. */
const replaces = (table: string) => `(EXCLUDED."full" OR NOT ${table}."full")`;

/** Each column takes the incoming value when the incoming event replaces, otherwise only fills gaps. */
const preferNewer = (table: string, columns: string[]) =>
  columns
    .map(
      (column) =>
        `${column} = CASE WHEN ${replaces(table)} THEN COALESCE(EXCLUDED.${column}, ${table}.${column}) ELSE COALESCE(${table}.${column}, EXCLUDED.${column}) END`,
    )
    .join(',\n           ');

/** A `dhEmi` that is not a date is kept as unknown rather than failing the whole lot. */
function dateOrNull(value: string): Date | null {
  const date = new Date(value);
  return value === '' || Number.isNaN(date.getTime()) ? null : date;
}

/** `vNF` as numeric(15,2); a value we cannot read is stored as 0 and the note still shows. */
function amount(value: string): string {
  return /^\d{1,13}(\.\d{1,2})?$/.test(value) ? value : '0';
}

@Injectable()
export class TypeormPurchaseNotesRepository extends PurchaseNotesRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private notes(): string {
    return this.dataSource.getMetadata(PurchaseNoteOrmEntity).tablePath;
  }

  private eventsTable(): string {
    return this.dataSource.getMetadata(PurchaseNoteEventOrmEntity).tablePath;
  }

  private states(): string {
    return this.dataSource.getMetadata(PurchaseNoteSyncStateOrmEntity)
      .tablePath;
  }

  syncState(scope: NoteScope): Promise<PurchaseNoteSyncState> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<StateRow[]>(
        `SELECT * FROM ${this.states()} WHERE tenant_id = $1 AND company_id = $2 AND environment = $3`,
        [scope.tenantId, scope.companyId, scope.environment],
      );
      return rows[0]
        ? this.toState(rows[0])
        : {
            companyId: scope.companyId,
            environment: scope.environment,
            lastNsu: '000000000000000',
            maxNsu: '000000000000000',
            nextAllowedAt: null,
            autoSync: false,
            autoRequestXml: false,
            lastSyncedAt: null,
            lastResult: null,
            lastMessage: null,
          };
    });
  }

  dueForAutoSync(tenantId: string, now: Date): Promise<NoteScope[]> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{ company_id: string; environment: string }>
      >(
        `SELECT company_id, environment FROM ${this.states()}
         WHERE tenant_id = $1 AND auto_sync = true AND (next_allowed_at IS NULL OR next_allowed_at <= $2)
         ORDER BY company_id, environment`,
        [tenantId, now],
      );
      return rows.map((row) => ({
        tenantId,
        companyId: row.company_id,
        environment: row.environment as ExecutionEnvironment,
      }));
    });
  }

  saveSyncState(
    scope: NoteScope,
    patch: Partial<Omit<PurchaseNoteSyncState, 'companyId' | 'environment'>>,
  ): Promise<PurchaseNoteSyncState> {
    return runWithTenant(scope.tenantId, async () => {
      const entries = Object.entries(patch).filter(
        ([key, value]) => key in STATE_FIELDS && value !== undefined,
      );
      const columns = entries.map(([key]) => STATE_FIELDS[key]);
      const values = entries.map(([, value]) => value);
      const insertColumns = [
        'tenant_id',
        'environment',
        'company_id',
        ...columns,
      ];
      const placeholders = insertColumns.map((_, i) => `$${i + 1}`).join(', ');
      const updates = columns
        .map((column) => `${column} = EXCLUDED.${column}`)
        .concat('updated_at = now()')
        .join(', ');
      const rows = await this.dataSource.query<StateRow[]>(
        `INSERT INTO ${this.states()} (${insertColumns.join(', ')}) VALUES (${placeholders})
         ON CONFLICT (company_id, environment) DO UPDATE SET ${updates} RETURNING *`,
        [scope.tenantId, scope.environment, scope.companyId, ...values],
      );
      return this.toState(rows[0]);
    });
  }

  upsert(
    scope: NoteScope,
    summary: NoteSummary,
    nsu: string | null,
    fullXml: string | null,
  ): Promise<void> {
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `INSERT INTO ${this.notes()} (tenant_id, environment, company_id, access_key, nsu, issuer_tax_id, issuer_name,
           issued_at, total_amount, status, full_xml)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (company_id, environment, access_key) DO UPDATE SET
           nsu = COALESCE(${this.notes()}.nsu, EXCLUDED.nsu),
           issuer_name = EXCLUDED.issuer_name,
           issued_at = COALESCE(EXCLUDED.issued_at, ${this.notes()}.issued_at),
           total_amount = EXCLUDED.total_amount,
           status = CASE WHEN ${this.notes()}.status = 'cancelled' THEN 'cancelled' ELSE EXCLUDED.status END,
           full_xml = COALESCE(${this.notes()}.full_xml, EXCLUDED.full_xml),
           xml_requested_at = CASE WHEN EXCLUDED.full_xml IS NOT NULL THEN NULL ELSE ${this.notes()}.xml_requested_at END,
           xml_request_error = CASE WHEN EXCLUDED.full_xml IS NOT NULL THEN NULL ELSE ${this.notes()}.xml_request_error END,
           updated_at = now()`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          summary.accessKey,
          nsu,
          summary.issuerTaxId.slice(0, 14),
          summary.issuerName || summary.issuerTaxId,
          dateOrNull(summary.issuedAt),
          amount(summary.totalAmount),
          summary.status,
          fullXml,
        ],
      );
    });
  }

  markCancelled(scope: NoteScope, accessKey: string): Promise<void> {
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `UPDATE ${this.notes()} SET status = 'cancelled', xml_requested_at = NULL, updated_at = now()
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND access_key = $4`,
        [scope.tenantId, scope.companyId, scope.environment, accessKey],
      );
    });
  }

  saveEvent(
    scope: NoteScope,
    event: ReceivedEvent,
    nsu: string | null,
    xml: string,
  ): Promise<void> {
    const table = this.eventsTable();
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `INSERT INTO ${table} (tenant_id, environment, company_id, access_key, nsu, event_type, sequence,
           occurred_at, registered_at, author_tax_id, author_organ, description, detail, protocol, "full", xml)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         ON CONFLICT (company_id, environment, access_key, event_type, sequence) DO UPDATE SET
           nsu = COALESCE(${table}.nsu, EXCLUDED.nsu),
           ${preferNewer(table, ['occurred_at', 'registered_at', 'author_tax_id', 'author_organ', 'detail', 'protocol'])},
           description = CASE WHEN ${replaces(table)} THEN EXCLUDED.description ELSE ${table}.description END,
           xml = CASE WHEN ${replaces(table)} THEN EXCLUDED.xml ELSE ${table}.xml END,
           "full" = ${table}."full" OR EXCLUDED."full",
           updated_at = now()`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          event.accessKey,
          nsu,
          event.eventType,
          event.sequence,
          dateOrNull(event.occurredAt),
          dateOrNull(event.registeredAt ?? ''),
          event.authorTaxId?.slice(0, 14) ?? null,
          event.authorOrgan?.slice(0, 2) ?? null,
          event.description.slice(0, 120),
          event.detail ?? null,
          event.protocol?.slice(0, 64) ?? null,
          event.full,
          xml,
        ],
      );
    });
  }

  events(scope: NoteScope, accessKey: string): Promise<PurchaseNoteEvent[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<EventRow[]>(
        `SELECT ${EVENT_COLUMNS} FROM ${this.eventsTable()}
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND access_key = $4
         ORDER BY occurred_at ASC NULLS LAST, event_type, sequence`,
        [scope.tenantId, scope.companyId, scope.environment, accessKey],
      );
      return rows.map((row) => toEvent(row));
    });
  }

  eventXml(
    scope: NoteScope,
    eventId: string,
  ): Promise<{
    accessKey: string;
    eventType: string;
    sequence: number;
    xml: string;
  } | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{
          access_key: string;
          event_type: string;
          sequence: number;
          xml: string;
        }>
      >(
        `SELECT access_key, event_type, sequence, xml FROM ${this.eventsTable()}
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND id = $4`,
        [scope.tenantId, scope.companyId, scope.environment, eventId],
      );
      const row = rows[0];
      return row
        ? {
            accessKey: row.access_key,
            eventType: row.event_type,
            sequence: Number(row.sequence),
            xml: row.xml,
          }
        : null;
    });
  }

  list(
    query: PurchaseNoteQuery,
  ): Promise<{ items: PurchaseNote[]; total: number }> {
    return runWithTenant(query.tenantId, async () => {
      const where = 'tenant_id = $1 AND company_id = $2 AND environment = $3';
      const params = [query.tenantId, query.companyId, query.environment];
      const [count] = await this.dataSource.query<Array<{ total: string }>>(
        `SELECT count(*)::text AS total FROM ${this.notes()} WHERE ${where}`,
        params,
      );
      const rows = await this.dataSource.query<NoteRow[]>(
        `SELECT ${NOTE_COLUMNS} FROM ${this.notes()} WHERE ${where}
         ORDER BY issued_at DESC NULLS LAST, created_at DESC LIMIT $4 OFFSET $5`,
        [...params, query.pageSize, (query.page - 1) * query.pageSize],
      );
      return {
        items: rows.map((row) => this.toNote(row)),
        total: Number(count?.total ?? 0),
      };
    });
  }

  find(scope: NoteScope, id: string): Promise<PurchaseNote | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<NoteRow[]>(
        `SELECT ${NOTE_COLUMNS} FROM ${this.notes()}
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND id = $4`,
        [scope.tenantId, scope.companyId, scope.environment, id],
      );
      return rows[0] ? this.toNote(rows[0]) : null;
    });
  }

  fullXml(scope: NoteScope, id: string): Promise<string | null> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{ full_xml: string | null }>
      >(
        `SELECT full_xml FROM ${this.notes()}
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND id = $4`,
        [scope.tenantId, scope.companyId, scope.environment, id],
      );
      return rows[0]?.full_xml ?? null;
    });
  }

  select(
    scope: NoteScope,
    selection: PurchaseNoteSelection,
    limit: number,
  ): Promise<PurchaseNote[]> {
    return runWithTenant(scope.tenantId, async () => {
      const base = [scope.tenantId, scope.companyId, scope.environment];
      const rows =
        'ids' in selection
          ? await this.dataSource.query<NoteRow[]>(
              `SELECT ${NOTE_COLUMNS} FROM ${this.notes()}
               WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND id = ANY($4::uuid[])
               ORDER BY issued_at ASC NULLS LAST, created_at ASC LIMIT $5`,
              [...base, selection.ids, limit],
            )
          : await this.dataSource.query<NoteRow[]>(
              `SELECT ${NOTE_COLUMNS} FROM ${this.notes()}
               WHERE tenant_id = $1 AND company_id = $2 AND environment = $3
                 AND issued_at >= $4 AND issued_at < $5
               ORDER BY issued_at ASC, created_at ASC LIMIT $6`,
              [...base, selection.from, selection.to, limit],
            );
      return rows.map((row) => this.toNote(row));
    });
  }

  markAwareness(
    scope: NoteScope,
    id: string,
    protocol: string | null,
  ): Promise<void> {
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `UPDATE ${this.notes()} SET awareness_sent_at = COALESCE(awareness_sent_at, now()),
           awareness_protocol = COALESCE(awareness_protocol, $5), updated_at = now()
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND id = $4`,
        [scope.tenantId, scope.companyId, scope.environment, id, protocol],
      );
    });
  }

  markManifestation(
    scope: NoteScope,
    id: string,
    answer: {
      kind: PurchaseNoteManifestation;
      reason: string | null;
      protocol: string | null;
    },
  ): Promise<boolean> {
    return runWithTenant(scope.tenantId, async () => {
      const result = await this.dataSource.query<
        Array<{ id: string }> | [Array<{ id: string }>, number]
      >(
        `UPDATE ${this.notes()} SET manifestation = $5, manifestation_at = now(),
           manifestation_reason = $6, manifestation_protocol = $7, updated_at = now()
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND id = $4
           AND manifestation IS NULL
         RETURNING id`,
        [
          scope.tenantId,
          scope.companyId,
          scope.environment,
          id,
          answer.kind,
          answer.reason,
          answer.protocol,
        ],
      );
      // An UPDATE answers [rows, count] in the pg driver of TypeORM.
      return rowsOf(result).length > 0;
    });
  }

  queueXmlRequests(
    scope: NoteScope,
    by: { ids: string[] } | { accessKeys: string[] },
  ): Promise<string[]> {
    const column = 'ids' in by ? 'id' : 'access_key';
    const values = 'ids' in by ? by.ids : by.accessKeys;
    const cast = 'ids' in by ? 'uuid[]' : 'varchar[]';
    if (values.length === 0) return Promise.resolve([]);
    return runWithTenant(scope.tenantId, async () => {
      const result = await this.dataSource.query<
        Array<{ id: string }> | [Array<{ id: string }>, number]
      >(
        `UPDATE ${this.notes()} SET xml_requested_at = COALESCE(xml_requested_at, now()),
           xml_request_attempts = CASE WHEN xml_requested_at IS NULL THEN 0 ELSE xml_request_attempts END,
           xml_request_error = NULL, updated_at = now()
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND ${column} = ANY($4::${cast})
           AND status = 'authorized' AND full_xml IS NULL
         RETURNING id`,
        [scope.tenantId, scope.companyId, scope.environment, values],
      );
      return rowsOf(result).map((row) => row.id);
    });
  }

  scopesWithXmlQueue(tenantId: string): Promise<NoteScope[]> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{ company_id: string; environment: string }>
      >(
        `SELECT DISTINCT company_id, environment FROM ${this.notes()}
         WHERE tenant_id = $1 AND xml_requested_at IS NOT NULL
         ORDER BY company_id, environment`,
        [tenantId],
      );
      return rows.map((row) => ({
        tenantId,
        companyId: row.company_id,
        environment: row.environment as ExecutionEnvironment,
      }));
    });
  }

  nextQueued(scope: NoteScope, limit: number): Promise<QueuedNote[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{ id: string; access_key: string; xml_request_attempts: number }>
      >(
        `SELECT id, access_key, xml_request_attempts FROM ${this.notes()}
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND xml_requested_at IS NOT NULL
         ORDER BY xml_requested_at, created_at LIMIT $4`,
        [scope.tenantId, scope.companyId, scope.environment, limit],
      );
      return rows.map((row) => ({
        id: row.id,
        accessKey: row.access_key,
        attempts: Number(row.xml_request_attempts),
      }));
    });
  }

  markQueueAttempt(
    scope: NoteScope,
    id: string,
    error: string,
    giveUp: boolean,
  ): Promise<void> {
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `UPDATE ${this.notes()} SET xml_request_attempts = xml_request_attempts + 1,
           xml_request_error = $5,
           xml_requested_at = CASE WHEN $6 THEN NULL ELSE xml_requested_at END,
           updated_at = now()
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND id = $4`,
        [
          scope.tenantId,
          scope.companyId,
          scope.environment,
          id,
          error.slice(0, 300),
          giveUp,
        ],
      );
    });
  }

  takeKeyQuery(
    scope: NoteScope,
    now: Date,
    perHour: number,
  ): Promise<{ allowed: boolean; retryAt: Date | null }> {
    return runWithTenant(scope.tenantId, async () => {
      const hourAgo = new Date(now.getTime() - 3_600_000);
      // One statement: two clicks at the same time never take the same query.
      const result = await this.dataSource.query<
        Array<{ id: string }> | [Array<{ id: string }>, number]
      >(
        `INSERT INTO ${this.states()} (tenant_id, environment, company_id, key_window_started_at, key_queries)
         VALUES ($1, $2, $3, $4, 1)
         ON CONFLICT (company_id, environment) DO UPDATE SET
           key_window_started_at = CASE
             WHEN ${this.states()}.key_window_started_at IS NULL OR ${this.states()}.key_window_started_at <= $5
             THEN $4 ELSE ${this.states()}.key_window_started_at END,
           key_queries = CASE
             WHEN ${this.states()}.key_window_started_at IS NULL OR ${this.states()}.key_window_started_at <= $5
             THEN 1 ELSE ${this.states()}.key_queries + 1 END,
           updated_at = now()
         WHERE ${this.states()}.key_window_started_at IS NULL
            OR ${this.states()}.key_window_started_at <= $5
            OR ${this.states()}.key_queries < $6
         RETURNING id`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          now,
          hourAgo,
          perHour,
        ],
      );
      if (rowsOf(result).length > 0) return { allowed: true, retryAt: null };
      const [row] = await this.dataSource.query<
        Array<{ key_window_started_at: Date | null }>
      >(
        `SELECT key_window_started_at FROM ${this.states()}
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3`,
        [scope.tenantId, scope.companyId, scope.environment],
      );
      const started = row?.key_window_started_at;
      return {
        allowed: false,
        retryAt: started ? new Date(started.getTime() + 3_600_000) : null,
      };
    });
  }

  markImported(scope: NoteScope, id: string, stock: boolean): Promise<void> {
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `UPDATE ${this.notes()} SET imported_at = now(),
           stock_added_at = CASE WHEN $5 THEN COALESCE(stock_added_at, now()) ELSE stock_added_at END,
           updated_at = now()
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND id = $4`,
        [scope.tenantId, scope.companyId, scope.environment, id, stock],
      );
    });
  }

  private toNote(row: NoteRow): PurchaseNote {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      environment: row.environment as ExecutionEnvironment,
      companyId: row.company_id,
      accessKey: row.access_key,
      nsu: row.nsu,
      issuerTaxId: row.issuer_tax_id,
      issuerName: row.issuer_name,
      issuedAt: row.issued_at,
      totalAmount: Number(row.total_amount).toFixed(2),
      status: row.status as PurchaseNoteStatus,
      hasFullXml: row.has_full_xml,
      awarenessSentAt: row.awareness_sent_at,
      manifestation: row.manifestation as PurchaseNoteManifestation | null,
      manifestationAt: row.manifestation_at,
      manifestationReason: row.manifestation_reason,
      importedAt: row.imported_at,
      stockAddedAt: row.stock_added_at,
      xmlRequestedAt: row.xml_requested_at,
      xmlRequestError: row.xml_request_error,
      createdAt: row.created_at,
    };
  }

  private toState(row: StateRow): PurchaseNoteSyncState {
    return {
      companyId: row.company_id,
      environment: row.environment as ExecutionEnvironment,
      lastNsu: row.last_nsu,
      maxNsu: row.max_nsu,
      nextAllowedAt: row.next_allowed_at,
      autoSync: row.auto_sync,
      autoRequestXml: row.auto_request_xml,
      lastSyncedAt: row.last_synced_at,
      lastResult: row.last_result as SyncResult | null,
      lastMessage: row.last_message,
    };
  }
}

export function toEvent(row: EventRow): PurchaseNoteEvent {
  return {
    id: row.id,
    accessKey: row.access_key,
    nsu: row.nsu,
    eventType: row.event_type,
    sequence: Number(row.sequence),
    occurredAt: row.occurred_at,
    registeredAt: row.registered_at,
    authorTaxId: row.author_tax_id,
    authorOrgan: row.author_organ,
    description: row.description,
    detail: row.detail,
    protocol: row.protocol,
    full: row.full,
    createdAt: row.created_at,
  };
}
