import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { PortalDocumentOrmEntity } from '@/modules/portal-sync/infra/portal-document.orm-entity';
import {
  ReceivedNfseRepository,
  type ReceivedNfseEvent,
  type ReceivedNfseFilter,
  type ReceivedNfseScope,
  type ReceivedNfseXml,
  type StoredReceivedNfse,
} from '../domain/received-nfse';

/** `%` and `_` typed by the person are letters, not wildcards. */
const likeText = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The provider's tax id sits in the access key, 14 characters from the 10th (7 city digits,
 * environment, type of inscription). A note is received when that is not the company's own CNPJ.
 */
export function receivedCondition(alias: string, companies: string): string {
  return `upper(substr(${alias}.access_key, 10, 14)) <> (
      SELECT lpad(upper(regexp_replace(c.tax_id, '[^0-9A-Za-z]', '', 'g')), 14, '0')
        FROM ${companies} c WHERE c.id = ${alias}.company_id AND c.tenant_id = ${alias}.tenant_id)`;
}

interface Row {
  id: string;
  access_key: string;
  xml: string;
  generated_at: Date;
  total: string;
  events: Array<{ id: string; eventType: string | null; at: string }>;
}

/** NFS-e issued to the company by other providers, from the documents the portal sync stored. */
@Injectable()
export class TypeormReceivedNfseRepository extends ReceivedNfseRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private table(entity: Parameters<DataSource['getMetadata']>[0]): string {
    return this.dataSource.getMetadata(entity).tablePath;
  }

  list(
    scope: ReceivedNfseScope,
    filter: ReceivedNfseFilter,
  ): Promise<{ items: StoredReceivedNfse[]; total: number }> {
    const documents = this.table(PortalDocumentOrmEntity);
    const companies = this.table(CompanyOrmEntity);
    const params: unknown[] = [
      scope.tenantId,
      scope.companyId,
      scope.environment,
    ];
    const where = [
      'd.tenant_id = $1',
      'd.company_id = $2',
      'd.environment = $3',
      "d.document_type = 'NFSE'",
      receivedCondition('d', companies),
    ];
    const add = (sql: (n: string) => string, value: unknown) => {
      params.push(value);
      where.push(sql(`$${params.length}`));
    };
    if (filter.from) add((p) => `d.generated_at >= ${p}`, filter.from);
    if (filter.to) add((p) => `d.generated_at < ${p}`, filter.to);
    const search = filter.search?.trim();
    if (search) {
      // Only digits and the marks of a CNPJ: the provider's tax id. Anything else: text in the note.
      const digits = search.replace(/\D/g, '');
      if (digits.length >= 3 && /^[\d.\-/\s]+$/.test(search))
        add((p) => `substr(d.access_key, 10, 14) LIKE ${p}`, `%${digits}%`);
      else add((p) => `d.xml ILIKE ${p}`, `%${likeText(search)}%`);
    }
    params.push(filter.pageSize, (filter.page - 1) * filter.pageSize);
    const sql = `SELECT d.id, d.access_key, d.xml, d.generated_at, count(*) OVER () AS total,
        COALESCE((SELECT json_agg(json_build_object('id', e.id, 'eventType', e.event_type, 'at', e.generated_at) ORDER BY e.nsu)
          FROM ${documents} e
          WHERE e.tenant_id = d.tenant_id AND e.company_id = d.company_id AND e.environment = d.environment
            AND e.access_key = d.access_key AND e.document_type = 'EVENTO'), '[]'::json) AS events
      FROM ${documents} d
      WHERE ${where.join(' AND ')}
      ORDER BY d.generated_at DESC, d.nsu DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`;
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.dataSource.query<Row[]>(sql, params);
      return {
        total: rows.length > 0 ? Number(rows[0].total) : 0,
        items: rows.map((row) => ({
          id: row.id,
          accessKey: row.access_key,
          xml: row.xml,
          receivedAt: new Date(row.generated_at),
          events: row.events.flatMap((event): ReceivedNfseEvent[] =>
            event.eventType
              ? [
                  {
                    id: event.id,
                    eventType: event.eventType,
                    at: new Date(event.at),
                  },
                ]
              : [],
          ),
        })),
      };
    });
  }

  xml(
    scope: ReceivedNfseScope,
    documentId: string,
  ): Promise<ReceivedNfseXml | null> {
    const documents = this.table(PortalDocumentOrmEntity);
    const companies = this.table(CompanyOrmEntity);
    return runWithTenant(scope.tenantId, async () => {
      const [row] = await this.dataSource.query<
        Array<{
          access_key: string;
          document_type: string;
          event_type: string | null;
          xml: string;
        }>
      >(
        `SELECT d.access_key, d.document_type, d.event_type, d.xml FROM ${documents} d
         WHERE d.tenant_id = $1 AND d.company_id = $2 AND d.environment = $3 AND d.id = $4
           AND d.document_type IN ('NFSE', 'EVENTO') AND ${receivedCondition('d', companies)}`,
        [scope.tenantId, scope.companyId, scope.environment, documentId],
      );
      return row
        ? {
            accessKey: row.access_key,
            documentType: row.document_type,
            eventType: row.event_type,
            xml: row.xml,
          }
        : null;
    });
  }
}
