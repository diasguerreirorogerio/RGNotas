import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { InvoiceEventOrmEntity } from '@/modules/invoice/infra/invoice-event.orm-entity';
import { InvoiceOrmEntity } from '@/modules/invoice/infra/invoice.orm-entity';
import { NfeDocumentEventOrmEntity } from '@/modules/nfe/infra/nfe-document-event.orm-entity';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import { PurchaseNoteEventOrmEntity } from '@/modules/purchase-notes/infra/purchase-note-event.orm-entity';
import { PurchaseNoteOrmEntity } from '@/modules/purchase-notes/infra/purchase-note.orm-entity';
import { PurchaseNoteSyncStateOrmEntity } from '@/modules/purchase-notes/infra/purchase-note-sync-state.orm-entity';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { PortalDocumentOrmEntity } from '@/modules/portal-sync/infra/portal-document.orm-entity';
import {
  FreightNoteEventOrmEntity,
  FreightNoteOrmEntity,
} from '@/modules/freight-notes/infra/freight-note.orm-entity';
import { FreightNoteSyncStateOrmEntity } from '@/modules/freight-notes/infra/freight-note.orm-entity';
import { PortalSyncCursorOrmEntity } from '@/modules/portal-sync/infra/portal-sync-cursor.orm-entity';
import { receivedCondition } from '@/modules/received-nfse/infra/typeorm-received-nfse.repository';
import {
  ANSWER_DAYS,
  DEADLINE_WINDOW_DAYS,
  FiscalEventsRepository,
  type FiscalEvent,
  type FiscalEventDigest,
  type FiscalEventsHealth,
  type ReadingHealth,
  type FiscalEventDirection,
  type FiscalEventFilter,
  type FiscalEventModel,
  type FiscalEventScope,
  type FiscalEventSource,
  type FiscalEventStatus,
  type FiscalEventSummary,
} from '../domain/fiscal-event';

interface Row {
  id: string;
  source: string;
  direction: string;
  model: string;
  occurred_at: Date | null;
  event_type: string;
  description: string;
  status: string;
  document_id: string | null;
  document_number: string | null;
  access_key: string | null;
  counterpart_name: string | null;
  counterpart_tax_id: string | null;
  detail: string | null;
  event_xml_id: string | null;
}

const DAY_MS = 86_400_000;

interface StateRow {
  auto_sync: boolean;
  last_synced_at: Date | null;
  last_result: string | null;
  last_message: string | null;
  next_allowed_at: Date | null;
  last_nsu: string;
  max_nsu: string;
}

/** `%` and `_` typed by the person are letters, not wildcards. */
const likeText = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The panel of events reads four tables at once, each under the tenant's row security: the events
 * the SEFAZ distributed for purchase notes, the answers the company registered for them, the events
 * of the company's own NF-e and NFC-e, and what the national portal said about its NFS-e.
 */
@Injectable()
export class TypeormFiscalEventsRepository extends FiscalEventsRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(entity: Parameters<DataSource['getMetadata']>[0]): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  /** The UNION of the sources the person may see; $1 tenant, $2 company, $3 environment. */
  private union(scope: FiscalEventScope): string {
    const events = this.table(PurchaseNoteEventOrmEntity);
    const notes = this.table(PurchaseNoteOrmEntity);
    const nfeEvents = this.table(NfeDocumentEventOrmEntity);
    const nfe = this.table(NfeDocumentOrmEntity);
    const invoiceEvents = this.table(InvoiceEventOrmEntity);
    const invoices = this.table(InvoiceOrmEntity);
    const parts: string[] = [];
    if (scope.sees.nfe) {
      parts.push(`SELECT 'received:' || e.id AS id, 'received' AS source, 'received' AS direction,
          CASE substr(e.access_key, 21, 2) WHEN '65' THEN 'nfce' ELSE 'nfe' END AS model,
          e.occurred_at, e.event_type, e.description, 'registered' AS status,
          n.id::text AS document_id, NULLIF(ltrim(substr(e.access_key, 26, 9), '0'), '') AS document_number,
          e.access_key::text AS access_key, n.issuer_name AS counterpart_name,
          COALESCE(n.issuer_tax_id, e.author_tax_id) AS counterpart_tax_id, e.detail, e.id::text AS event_xml_id
        FROM ${events} e
        LEFT JOIN ${notes} n ON n.tenant_id = e.tenant_id AND n.company_id = e.company_id
          AND n.environment = e.environment AND n.access_key = e.access_key
        WHERE e.tenant_id = $1 AND e.company_id = $2 AND e.environment = $3`);
      // Events of the CT-e of freight the Ambiente Nacional distributed to the company.
      const freightEvents = this.table(FreightNoteEventOrmEntity);
      const freight = this.table(FreightNoteOrmEntity);
      parts.push(`SELECT 'cte:' || fe.id AS id, 'received_cte' AS source, 'received' AS direction,
          'cte' AS model, fe.occurred_at, fe.event_type, fe.description, 'registered' AS status,
          f.id::text AS document_id, COALESCE(f.number, NULLIF(ltrim(substr(fe.access_key, 26, 9), '0'), '')) AS document_number,
          fe.access_key::text AS access_key, f.issuer_name AS counterpart_name,
          COALESCE(f.issuer_tax_id, substr(fe.access_key, 7, 14)) AS counterpart_tax_id, NULL::text AS detail,
          fe.id::text AS event_xml_id
        FROM ${freightEvents} fe
        LEFT JOIN ${freight} f ON f.tenant_id = fe.tenant_id AND f.company_id = fe.company_id
          AND f.environment = fe.environment AND f.access_key = fe.access_key
        WHERE fe.tenant_id = $1 AND fe.company_id = $2 AND fe.environment = $3`);
      // What the company itself registered, unless the SEFAZ already distributed the same event.
      const notDistributed = (
        type: string,
      ) => `NOT EXISTS (SELECT 1 FROM ${events} d
          WHERE d.tenant_id = n.tenant_id AND d.company_id = n.company_id AND d.environment = n.environment
            AND d.access_key = n.access_key AND d.event_type = ${type})`;
      const answerColumns = `n.id::text AS document_id,
          NULLIF(ltrim(substr(n.access_key, 26, 9), '0'), '') AS document_number,
          n.access_key::text AS access_key, n.issuer_name AS counterpart_name,
          n.issuer_tax_id AS counterpart_tax_id`;
      parts.push(`SELECT 'awareness:' || n.id AS id, 'answer' AS source, 'received' AS direction,
          'nfe' AS model, n.awareness_sent_at AS occurred_at, '210210' AS event_type,
          'Ciência da Operação' AS description, 'registered' AS status, ${answerColumns},
          NULL::text AS detail, NULL::text AS event_xml_id
        FROM ${notes} n
        WHERE n.tenant_id = $1 AND n.company_id = $2 AND n.environment = $3
          AND n.awareness_sent_at IS NOT NULL AND ${notDistributed(`'210210'`)}`);
      const answerType = `CASE n.manifestation WHEN 'confirmed' THEN '210200' WHEN 'unknown' THEN '210220' ELSE '210240' END`;
      parts.push(`SELECT 'answer:' || n.id AS id, 'answer' AS source, 'received' AS direction,
          'nfe' AS model, n.manifestation_at AS occurred_at, ${answerType} AS event_type,
          CASE n.manifestation WHEN 'confirmed' THEN 'Confirmação da Operação'
            WHEN 'unknown' THEN 'Desconhecimento da Operação' ELSE 'Operação não Realizada' END
            AS description,
          'registered' AS status, ${answerColumns}, n.manifestation_reason AS detail,
          NULL::text AS event_xml_id
        FROM ${notes} n
        WHERE n.tenant_id = $1 AND n.company_id = $2 AND n.environment = $3
          AND n.manifestation_at IS NOT NULL AND ${notDistributed(answerType)}`);
      parts.push(`SELECT 'issued:' || ev.id AS id, 'issued_nfe' AS source, 'issued' AS direction,
          CASE d.model WHEN 65 THEN 'nfce' ELSE 'nfe' END AS model, ev.created_at AS occurred_at,
          ev.tp_evento::text AS event_type,
          CASE ev.tp_evento WHEN '110111' THEN 'Cancelamento' WHEN '110110' THEN 'Carta de correção'
            WHEN '110112' THEN 'Cancelamento por substituição' ELSE 'Evento ' || ev.tp_evento END
            AS description,
          CASE ev.status WHEN 'registered' THEN 'registered' WHEN 'rejected' THEN 'rejected' ELSE 'pending' END
            AS status,
          d.id::text AS document_id, d.number::text AS document_number, d.access_key::text AS access_key,
          NULLIF(d.recipient->>'name', '') AS counterpart_name,
          NULLIF(d.recipient->>'taxId', '') AS counterpart_tax_id,
          CASE WHEN ev.status = 'rejected' THEN NULLIF(trim(COALESCE(ev.c_stat, '') || ' ' || COALESCE(ev.x_motivo, '')), '')
            ELSE ev.text END AS detail,
          NULL::text AS event_xml_id
        FROM ${nfeEvents} ev
        JOIN ${nfe} d ON d.id = ev.document_id AND d.tenant_id = ev.tenant_id
        WHERE ev.tenant_id = $1 AND d.company_id = $2 AND d.environment = $3`);
    }
    if (scope.sees.nfse)
      parts.push(`SELECT 'nfse:' || ie.id AS id, 'issued_nfse' AS source, 'issued' AS direction,
          'nfse' AS model, ie.created_at AS occurred_at,
          COALESCE(ie.portal_event, ie.to_status)::text AS event_type,
          COALESCE(ie.portal_event, ie.to_status)::text AS description, 'registered' AS status,
          i.id::text AS document_id, i.nfse_number::text AS document_number, i.access_key::text AS access_key,
          NULLIF(i.customer_snapshot->>'name', '') AS counterpart_name,
          NULLIF(i.customer_snapshot->>'taxId', '') AS counterpart_tax_id, ie.reason AS detail,
          NULL::text AS event_xml_id
        FROM ${invoiceEvents} ie
        JOIN ${invoices} i ON i.id = ie.invoice_id
        WHERE i.tenant_id = $1 AND i.company_id = $2 AND i.environment = $3 AND ie.source = 'portal'`);
    if (scope.sees.nfse) {
      // Events of NFS-e issued to the company; the note's number and provider come from its XML.
      const documents = this.table(PortalDocumentOrmEntity);
      const companies = this.table(CompanyOrmEntity);
      parts.push(`SELECT 'rnfse:' || pe.id AS id, 'received_nfse' AS source, 'received' AS direction,
          'nfse' AS model, pe.generated_at AS occurred_at,
          pe.event_type::text AS event_type, pe.event_type::text AS description, 'registered' AS status,
          pn.id::text AS document_id, substring(pn.xml from '<nNFSe>([^<]{1,20})</nNFSe>') AS document_number,
          pe.access_key::text AS access_key,
          left(substring(substring(pn.xml from '<emit>.*</emit>') from '<xNome>([^<]+)</xNome>'), 200) AS counterpart_name,
          substr(pe.access_key, 10, 14) AS counterpart_tax_id, NULL::text AS detail,
          pe.id::text AS event_xml_id
        FROM ${documents} pe
        LEFT JOIN LATERAL (SELECT n.id, n.xml FROM ${documents} n
          WHERE n.tenant_id = pe.tenant_id AND n.company_id = pe.company_id AND n.environment = pe.environment
            AND n.access_key = pe.access_key AND n.document_type = 'NFSE' ORDER BY n.nsu LIMIT 1) pn ON true
        WHERE pe.tenant_id = $1 AND pe.company_id = $2 AND pe.environment = $3
          AND pe.document_type = 'EVENTO' AND pe.event_type IS NOT NULL AND ${receivedCondition('pe', companies)}`);
    }
    return parts.join('\n      UNION ALL\n      ');
  }

  list(
    scope: FiscalEventScope,
    filter: FiscalEventFilter,
  ): Promise<{ items: FiscalEvent[]; total: number }> {
    if (!scope.sees.nfe && !scope.sees.nfse)
      return Promise.resolve({ items: [], total: 0 });
    const params: unknown[] = [
      scope.tenantId,
      scope.companyId,
      scope.environment,
    ];
    const where: string[] = [];
    const add = (sql: (n: string) => string, value: unknown) => {
      params.push(value);
      where.push(sql(`$${params.length}`));
    };
    if (filter.from) add((p) => `ev.occurred_at >= ${p}`, filter.from);
    if (filter.to) add((p) => `ev.occurred_at < ${p}`, filter.to);
    if (filter.direction) add((p) => `ev.direction = ${p}`, filter.direction);
    if (filter.model) add((p) => `ev.model = ${p}`, filter.model);
    if (filter.status) add((p) => `ev.status = ${p}`, filter.status);
    if (filter.eventTypes?.length)
      add((p) => `ev.event_type = ANY(${p}::text[])`, filter.eventTypes);
    const search = filter.search?.trim();
    if (search) {
      const digits = search.replace(/\D/g, '');
      add(
        (p) =>
          `(ev.counterpart_name ILIKE ${p} ESCAPE '\\'` +
          (digits.length >= 3
            ? ` OR ev.counterpart_tax_id LIKE $${params.length + 1} OR ev.access_key LIKE $${params.length + 1}`
            : '') +
          ')',
        `%${likeText(search)}%`,
      );
      if (digits.length >= 3) params.push(`%${digits}%`);
    }
    if (filter.actionable)
      where.push(
        `(ev.status = 'rejected' OR (ev.source = 'received' AND ev.event_type IN ('110111', '110110')))`,
      );
    const body = `FROM (${this.union(scope)}) ev${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`;
    return runWithTenant(scope.tenantId, async () => {
      const [count] = await this.dataSource.query<Array<{ total: string }>>(
        `SELECT count(*)::text AS total ${body}`,
        params,
      );
      const rows = await this.dataSource.query<Row[]>(
        `SELECT ev.* ${body} ORDER BY ev.occurred_at DESC NULLS LAST, ev.id
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, filter.pageSize, (filter.page - 1) * filter.pageSize],
      );
      return {
        items: rows.map((row) => toEvent(row)),
        total: Number(count?.total ?? 0),
      };
    });
  }

  summary(scope: FiscalEventScope, now: Date): Promise<FiscalEventSummary> {
    const empty = {
      unanswered: 0,
      deadlineSoon: 0,
      receivedCancellations: 0,
      rejectedIssued: 0,
    };
    if (!scope.sees.nfe) return Promise.resolve(empty);
    const notes = this.table(PurchaseNoteOrmEntity);
    const events = this.table(PurchaseNoteEventOrmEntity);
    const nfeEvents = this.table(NfeDocumentEventOrmEntity);
    const nfe = this.table(NfeDocumentOrmEntity);
    const base = [scope.tenantId, scope.companyId, scope.environment];
    const answerStart = new Date(now.getTime() - ANSWER_DAYS * DAY_MS);
    const soon = new Date(
      now.getTime() - (ANSWER_DAYS - DEADLINE_WINDOW_DAYS) * DAY_MS,
    );
    return runWithTenant(scope.tenantId, async () => {
      const [row] = await this.dataSource.query<
        Array<{
          unanswered: string;
          deadline_soon: string;
          received_cancellations: string;
          rejected_issued: string;
        }>
      >(
        `SELECT
           (SELECT count(*) FROM ${notes} n WHERE n.tenant_id = $1 AND n.company_id = $2 AND n.environment = $3
              AND n.status = 'authorized' AND n.manifestation IS NULL AND n.issued_at > $4)::text AS unanswered,
           (SELECT count(*) FROM ${notes} n WHERE n.tenant_id = $1 AND n.company_id = $2 AND n.environment = $3
              AND n.status = 'authorized' AND n.manifestation IS NULL AND n.issued_at > $4 AND n.issued_at <= $5)::text
              AS deadline_soon,
           (SELECT count(*) FROM ${events} e WHERE e.tenant_id = $1 AND e.company_id = $2 AND e.environment = $3
              AND e.event_type = '110111' AND e.occurred_at >= $6)::text AS received_cancellations,
           (SELECT count(*) FROM ${nfeEvents} ev JOIN ${nfe} d ON d.id = ev.document_id AND d.tenant_id = ev.tenant_id
              WHERE ev.tenant_id = $1 AND d.company_id = $2 AND d.environment = $3
              AND ev.status = 'rejected' AND ev.created_at >= $7)::text AS rejected_issued`,
        [
          ...base,
          answerStart,
          soon,
          new Date(now.getTime() - 7 * DAY_MS),
          new Date(now.getTime() - 30 * DAY_MS),
        ],
      );
      return {
        unanswered: Number(row?.unanswered ?? 0),
        deadlineSoon: Number(row?.deadline_soon ?? 0),
        receivedCancellations: Number(row?.received_cancellations ?? 0),
        rejectedIssued: Number(row?.rejected_issued ?? 0),
      };
    });
  }

  digest(
    scope: FiscalEventScope,
    since: Date,
    now: Date,
  ): Promise<FiscalEventDigest> {
    const events = this.table(PurchaseNoteEventOrmEntity);
    const notes = this.table(PurchaseNoteOrmEntity);
    const states = this.table(PurchaseNoteSyncStateOrmEntity);
    const base = [scope.tenantId, scope.companyId, scope.environment];
    return runWithTenant(scope.tenantId, async () => {
      const cancelled = await this.dataSource.query<
        Array<{ number: string | null; supplier: string | null }>
      >(
        `SELECT NULLIF(ltrim(substr(e.access_key, 26, 9), '0'), '') AS number, n.issuer_name AS supplier
           FROM ${events} e
           LEFT JOIN ${notes} n ON n.tenant_id = e.tenant_id AND n.company_id = e.company_id
             AND n.environment = e.environment AND n.access_key = e.access_key
          WHERE e.tenant_id = $1 AND e.company_id = $2 AND e.environment = $3
            AND e.event_type = '110111' AND e.created_at >= $4 AND e.created_at < $5
          ORDER BY e.created_at LIMIT 20`,
        [...base, since, now],
      );
      const [row] = await this.dataSource.query<
        Array<{ corrected: string; rejected: string; stopped: boolean | null }>
      >(
        `SELECT
           (SELECT count(*) FROM ${events} e WHERE e.tenant_id = $1 AND e.company_id = $2 AND e.environment = $3
              AND e.event_type = '110110' AND e.created_at >= $4 AND e.created_at < $5)::text AS corrected,
           (SELECT count(*) FROM ${this.table(NfeDocumentEventOrmEntity)} ev
              JOIN ${this.table(NfeDocumentOrmEntity)} d ON d.id = ev.document_id AND d.tenant_id = ev.tenant_id
              WHERE ev.tenant_id = $1 AND d.company_id = $2 AND d.environment = $3
              AND ev.status = 'rejected' AND ev.updated_at >= $4 AND ev.updated_at < $5)::text AS rejected,
           (SELECT s.auto_sync AND s.last_result IN ('rejected', 'throttled') FROM ${states} s
              WHERE s.tenant_id = $1 AND s.company_id = $2 AND s.environment = $3) AS stopped`,
        [...base, since, now],
      );
      const summary = await this.summary(scope, now);
      return {
        cancelledPurchases: cancelled,
        correctedPurchases: Number(row?.corrected ?? 0),
        deadlineSoon: summary.deadlineSoon,
        rejectedIssued: Number(row?.rejected ?? 0),
        searchStopped: row?.stopped === true,
      };
    });
  }

  health(scope: FiscalEventScope): Promise<FiscalEventsHealth> {
    const params = [scope.tenantId, scope.companyId, scope.environment];
    const where = 'tenant_id = $1 AND company_id = $2 AND environment = $3';
    const reading = (row: StateRow | undefined): ReadingHealth | null =>
      row
        ? {
            autoSync: row.auto_sync,
            lastSyncedAt: row.last_synced_at,
            lastResult: row.last_result,
            lastMessage: row.last_message,
            nextAllowedAt: row.next_allowed_at,
            lastNsu: row.last_nsu,
            maxNsu: row.max_nsu,
          }
        : null;
    const notes = this.table(PurchaseNoteOrmEntity);
    const events = this.table(PurchaseNoteEventOrmEntity);
    return runWithTenant(scope.tenantId, async () => {
      const [purchase] = scope.sees.nfe
        ? await this.dataSource.query<StateRow[]>(
            `SELECT * FROM ${this.table(PurchaseNoteSyncStateOrmEntity)} WHERE ${where}`,
            params,
          )
        : [];
      const [freight] = scope.sees.nfe
        ? await this.dataSource.query<StateRow[]>(
            `SELECT * FROM ${this.table(FreightNoteSyncStateOrmEntity)} WHERE ${where}`,
            params,
          )
        : [];
      const [portal] = scope.sees.nfse
        ? await this.dataSource.query<
            Array<{
              last_run_at: Date | null;
              next_run_at: Date | null;
              failures: number;
              last_error: string | null;
            }>
          >(
            `SELECT last_run_at, next_run_at, failures, last_error FROM ${this.table(PortalSyncCursorOrmEntity)} WHERE ${where}`,
            params,
          )
        : [];
      // NSUs of the last thousand inside the range kept that have no document: a document the
      // reading passed without keeping (often a kind RGNotas does not read, such as a CT-e event).
      const missing =
        purchase && scope.sees.nfe
          ? await this.dataSource.query<Array<{ n: string; total: string }>>(
              `WITH kept AS (
                 SELECT nsu::bigint AS n FROM ${notes} WHERE ${where} AND nsu ~ '^[0-9]{1,15}$'
                 UNION SELECT nsu::bigint FROM ${events} WHERE ${where} AND nsu ~ '^[0-9]{1,15}$'),
               bounds AS (SELECT min(n) AS lo, max(n) AS hi FROM kept)
               SELECT s.n::text AS n, count(*) OVER () AS total
                 FROM bounds, generate_series(GREATEST(bounds.lo, bounds.hi - 999), bounds.hi) AS s(n)
                WHERE bounds.hi IS NOT NULL AND NOT EXISTS (SELECT 1 FROM kept WHERE kept.n = s.n)
                ORDER BY s.n DESC LIMIT 20`,
              params,
            )
          : [];
      const purchaseReading = reading(purchase);
      return {
        purchaseNotes: purchaseReading
          ? {
              ...purchaseReading,
              missingNsus: missing.map((row) => row.n),
              missingCount: missing.length > 0 ? Number(missing[0].total) : 0,
            }
          : null,
        freight: reading(freight),
        portal: portal
          ? {
              lastRunAt: portal.last_run_at,
              nextRunAt: portal.next_run_at,
              failures: Number(portal.failures),
              lastError: portal.last_error?.slice(0, 300) ?? null,
            }
          : null,
      };
    });
  }

  digestEnabled(scope: FiscalEventScope): Promise<boolean> {
    const states = this.table(PurchaseNoteSyncStateOrmEntity);
    return runWithTenant(scope.tenantId, async () => {
      const [row] = await this.dataSource.query<
        Array<{ events_digest: boolean }>
      >(
        `SELECT events_digest FROM ${states} WHERE tenant_id = $1 AND company_id = $2 AND environment = $3`,
        [scope.tenantId, scope.companyId, scope.environment],
      );
      return row?.events_digest === true;
    });
  }

  setDigest(scope: FiscalEventScope, enabled: boolean): Promise<void> {
    const states = this.table(PurchaseNoteSyncStateOrmEntity);
    return runWithTenant(scope.tenantId, async () => {
      await this.dataSource.query(
        `INSERT INTO ${states} (tenant_id, environment, company_id, events_digest) VALUES ($1, $2, $3, $4)
         ON CONFLICT (company_id, environment) DO UPDATE SET events_digest = EXCLUDED.events_digest, updated_at = now()`,
        [scope.tenantId, scope.environment, scope.companyId, enabled],
      );
    });
  }

  digestCompanies(tenantId: string): Promise<string[]> {
    const states = this.table(PurchaseNoteSyncStateOrmEntity);
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.query<Array<{ company_id: string }>>(
        `SELECT company_id FROM ${states}
         WHERE tenant_id = $1 AND environment = 'live' AND events_digest = true ORDER BY company_id`,
        [tenantId],
      );
      return rows.map((row) => row.company_id);
    });
  }
}

function toEvent(row: Row): FiscalEvent {
  return {
    id: row.id,
    source: row.source as FiscalEventSource,
    direction: row.direction as FiscalEventDirection,
    model: row.model as FiscalEventModel,
    occurredAt: row.occurred_at,
    eventType: row.event_type,
    description: row.description,
    status: row.status as FiscalEventStatus,
    documentId: row.document_id,
    documentNumber: row.document_number,
    accessKey: row.access_key?.trim() ?? null,
    counterpartName: row.counterpart_name,
    counterpartTaxId: row.counterpart_tax_id,
    detail: row.detail,
    eventXmlId: row.event_xml_id,
  };
}
