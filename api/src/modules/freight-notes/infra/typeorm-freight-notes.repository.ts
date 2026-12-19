import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type {
  FreightEventData,
  FreightNoteData,
  FreightTakerRole,
} from '@/infra/external/cte/cte-distribution';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  FreightNotesRepository,
  type FreightFilter,
  type FreightNote,
  type FreightScope,
  type FreightSyncState,
  type FreightXml,
} from '../domain/freight-note';
import {
  FreightNoteEventOrmEntity,
  FreightNoteOrmEntity,
  FreightNoteSyncStateOrmEntity,
} from './freight-note.orm-entity';

const STATE_FIELDS: Record<string, string> = {
  lastNsu: 'last_nsu',
  maxNsu: 'max_nsu',
  nextAllowedAt: 'next_allowed_at',
  autoSync: 'auto_sync',
  lastSyncedAt: 'last_synced_at',
  lastResult: 'last_result',
  lastMessage: 'last_message',
};

interface StateRow {
  last_nsu: string;
  max_nsu: string;
  next_allowed_at: Date | null;
  auto_sync: boolean;
  last_synced_at: Date | null;
  last_result: string | null;
  last_message: string | null;
}

interface NoteRow {
  id: string;
  access_key: string;
  number: string;
  series: string;
  issuer_tax_id: string;
  issuer_name: string;
  issued_at: Date | null;
  amount: string;
  taker_role: string | null;
  company_is_taker: boolean;
  origin: string | null;
  destination: string | null;
  status: string;
  total: string;
  events: Array<{
    id: string;
    eventType: string;
    description: string;
    occurredAt: string | null;
  }>;
}

/** A date the XML wrote, or null when it is not one. */
function when(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** CT-e de frete: notes, events and the reading state, each under the tenant's row security. */
@Injectable()
export class TypeormFreightNotesRepository extends FreightNotesRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(entity: Parameters<DataSource['getMetadata']>[0]): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  list(
    scope: FreightScope,
    filter: FreightFilter,
  ): Promise<{ items: FreightNote[]; total: number }> {
    const notes = this.table(FreightNoteOrmEntity);
    const events = this.table(FreightNoteEventOrmEntity);
    const companies = this.table(CompanyOrmEntity);
    const params: unknown[] = [
      scope.tenantId,
      scope.companyId,
      scope.environment,
    ];
    const taker = `n.taker_tax_id IS NOT NULL AND n.taker_tax_id = (SELECT regexp_replace(c.tax_id, '[^0-9A-Za-z]', '', 'g')
        FROM ${companies} c WHERE c.id = n.company_id AND c.tenant_id = n.tenant_id)`;
    const where = [
      'n.tenant_id = $1',
      'n.company_id = $2',
      'n.environment = $3',
    ];
    const add = (sql: (p: string) => string, value: unknown) => {
      params.push(value);
      where.push(sql(`$${params.length}`));
    };
    if (filter.from) add((p) => `n.issued_at >= ${p}`, filter.from);
    if (filter.to) add((p) => `n.issued_at < ${p}`, filter.to);
    if (filter.takerOnly) where.push(`(${taker})`);
    params.push(filter.pageSize, (filter.page - 1) * filter.pageSize);
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<NoteRow[]>(
        `SELECT n.id, n.access_key, n.number, n.series, n.issuer_tax_id, n.issuer_name, n.issued_at,
           n.amount::text AS amount, n.taker_role, COALESCE(${taker}, false) AS company_is_taker,
           n.origin, n.destination, n.status, count(*) OVER () AS total,
           COALESCE((SELECT json_agg(json_build_object('id', e.id, 'eventType', e.event_type,
               'description', e.description, 'occurredAt', e.occurred_at) ORDER BY e.occurred_at, e.sequence)
             FROM ${events} e WHERE e.tenant_id = n.tenant_id AND e.company_id = n.company_id
               AND e.environment = n.environment AND e.access_key = n.access_key), '[]'::json) AS events
         FROM ${notes} n
         WHERE ${where.join(' AND ')}
         ORDER BY n.issued_at DESC NULLS LAST, n.created_at DESC
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        total: rows.length > 0 ? Number(rows[0].total) : 0,
        items: rows.map((row) => ({
          id: row.id,
          accessKey: row.access_key,
          number: row.number,
          series: row.series,
          issuerTaxId: row.issuer_tax_id,
          issuerName: row.issuer_name,
          issuedAt: row.issued_at,
          amount: row.amount,
          takerRole: row.taker_role as FreightTakerRole | null,
          companyIsTaker: row.company_is_taker,
          origin: row.origin,
          destination: row.destination,
          status:
            row.status === 'cancelled'
              ? ('cancelled' as const)
              : ('authorized' as const),
          events: row.events.map((event) => ({
            id: event.id,
            eventType: event.eventType,
            description: event.description,
            occurredAt: when(event.occurredAt),
          })),
        })),
      };
    });
  }

  upsertNote(
    scope: FreightScope,
    data: FreightNoteData,
    nsu: string,
    xml: string,
  ): Promise<void> {
    const notes = this.table(FreightNoteOrmEntity);
    const events = this.table(FreightNoteEventOrmEntity);
    return runWithTenant(scope.tenantId, async () => {
      // A cancellation can arrive before the CT-e: the note is born cancelled then.
      await this.dataSource.query(
        `INSERT INTO ${notes} (tenant_id, environment, company_id, access_key, nsu, number, series, issuer_tax_id,
           issuer_name, issued_at, amount, taker_role, taker_tax_id, origin, destination, protocol, status, xml)
         VALUES ($1::uuid, $2::varchar, $3::uuid, $4::varchar, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
           CASE WHEN EXISTS (SELECT 1 FROM ${events} e WHERE e.tenant_id = $1::uuid AND e.company_id = $3::uuid
             AND e.environment = $2::varchar AND e.access_key = $4::varchar AND e.event_type = '110111') THEN 'cancelled' ELSE 'authorized' END,
           $17)
         ON CONFLICT (company_id, environment, access_key) DO UPDATE SET
           nsu = COALESCE(${notes}.nsu, EXCLUDED.nsu),
           xml = EXCLUDED.xml,
           protocol = COALESCE(EXCLUDED.protocol, ${notes}.protocol),
           updated_at = now()`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          data.accessKey,
          nsu,
          data.number.slice(0, 9),
          data.series.slice(0, 3),
          data.issuerTaxId.slice(0, 14),
          data.issuerName,
          when(data.issuedAt),
          /^\d+(\.\d+)?$/.test(data.amount) ? data.amount : '0',
          data.takerRole,
          data.takerTaxId?.slice(0, 14) ?? null,
          data.origin,
          data.destination,
          data.protocol,
          xml,
        ],
      );
    });
  }

  saveEvent(
    scope: FreightScope,
    data: FreightEventData,
    nsu: string,
    xml: string,
  ): Promise<void> {
    const events = this.table(FreightNoteEventOrmEntity);
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `INSERT INTO ${events} (tenant_id, environment, company_id, access_key, nsu, event_type, sequence,
           occurred_at, description, protocol, xml)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (company_id, environment, access_key, event_type, sequence) DO UPDATE SET
           xml = EXCLUDED.xml, protocol = COALESCE(EXCLUDED.protocol, ${events}.protocol), updated_at = now()`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          data.accessKey,
          nsu,
          data.eventType,
          Math.min(Math.max(data.sequence, 1), 999),
          when(data.occurredAt),
          data.description,
          data.protocol,
          xml,
        ],
      );
    });
  }

  markCancelled(scope: FreightScope, accessKey: string): Promise<void> {
    const notes = this.table(FreightNoteOrmEntity);
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `UPDATE ${notes} SET status = 'cancelled', updated_at = now()
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND access_key = $4`,
        [scope.tenantId, scope.companyId, scope.environment, accessKey],
      );
    });
  }

  noteXml(scope: FreightScope, id: string): Promise<FreightXml | null> {
    return this.xmlOf(this.table(FreightNoteOrmEntity), scope, id, 'cte');
  }

  eventXml(scope: FreightScope, id: string): Promise<FreightXml | null> {
    return this.xmlOf(
      this.table(FreightNoteEventOrmEntity),
      scope,
      id,
      'evento',
    );
  }

  private xmlOf(
    table: string,
    scope: FreightScope,
    id: string,
    kind: 'cte' | 'evento',
  ): Promise<FreightXml | null> {
    const type =
      kind === 'evento' ? `'-' || event_type || '-' || sequence` : `''`;
    return runWithTenant(scope.tenantId, async () => {
      const [row] = await this.dataSource.query<
        Array<{ access_key: string; suffix: string; xml: string }>
      >(
        `SELECT access_key, ${type} AS suffix, xml FROM ${table}
         WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND id = $4`,
        [scope.tenantId, scope.companyId, scope.environment, id],
      );
      return row
        ? {
            name: `${row.access_key}${row.suffix}-${kind === 'cte' ? 'procCTe' : 'evento'}.xml`,
            xml: row.xml,
          }
        : null;
    });
  }

  syncState(scope: FreightScope): Promise<FreightSyncState> {
    const states = this.table(FreightNoteSyncStateOrmEntity);
    return runWithTenant(scope.tenantId, async () => {
      const [row] = await this.dataSource.query<StateRow[]>(
        `SELECT * FROM ${states} WHERE tenant_id = $1 AND company_id = $2 AND environment = $3`,
        [scope.tenantId, scope.companyId, scope.environment],
      );
      return row
        ? toState(row)
        : {
            lastNsu: '000000000000000',
            maxNsu: '000000000000000',
            nextAllowedAt: null,
            autoSync: false,
            lastSyncedAt: null,
            lastResult: null,
            lastMessage: null,
          };
    });
  }

  saveSyncState(
    scope: FreightScope,
    patch: Partial<FreightSyncState>,
  ): Promise<FreightSyncState> {
    const states = this.table(FreightNoteSyncStateOrmEntity);
    return runWithTenant(scope.tenantId, async () => {
      const entries = Object.entries(patch).filter(
        ([key, value]) => key in STATE_FIELDS && value !== undefined,
      );
      const columns = entries.map(([key]) => STATE_FIELDS[key]);
      const insertColumns = [
        'tenant_id',
        'environment',
        'company_id',
        ...columns,
      ];
      const updates = columns
        .map((column) => `${column} = EXCLUDED.${column}`)
        .concat('updated_at = now()')
        .join(', ');
      const [row] = await this.dataSource.query<StateRow[]>(
        `INSERT INTO ${states} (${insertColumns.join(', ')})
         VALUES (${insertColumns.map((_, i) => `$${i + 1}`).join(', ')})
         ON CONFLICT (company_id, environment) DO UPDATE SET ${updates} RETURNING *`,
        [
          scope.tenantId,
          scope.environment,
          scope.companyId,
          ...entries.map(([, value]) => value),
        ],
      );
      return toState(row);
    });
  }

  dueForAutoSync(tenantId: string, now: Date): Promise<FreightScope[]> {
    const states = this.table(FreightNoteSyncStateOrmEntity);
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.query<
        Array<{ company_id: string; environment: string }>
      >(
        `SELECT company_id, environment FROM ${states}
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
}

function toState(row: StateRow): FreightSyncState {
  return {
    lastNsu: row.last_nsu,
    maxNsu: row.max_nsu,
    nextAllowedAt: row.next_allowed_at,
    autoSync: row.auto_sync,
    lastSyncedAt: row.last_synced_at,
    lastResult: row.last_result as FreightSyncState['lastResult'],
    lastMessage: row.last_message,
  };
}
