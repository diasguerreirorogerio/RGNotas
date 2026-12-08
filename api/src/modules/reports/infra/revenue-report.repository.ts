import { Injectable } from '@nestjs/common';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { requireTenantId } from '@/infra/persistence/typeorm/tenant-scope';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import {
  IRevenueReportRepository,
  nextDay,
  type CompanyRegime,
  type ReportTaxes,
  type ReportAmount,
  type ReportNoteType,
  type RevenueCustomer,
  type RevenueItem,
  type RevenueReportFilter,
} from '../domain/revenue-report';

const TIME_ZONE = 'America/Sao_Paulo';

type Row = { count: string; amount_cents: string | null };

const amount = (row: Row): ReportAmount => ({
  count: Number(row.count),
  amountCents: Number(row.amount_cents ?? 0),
});

/**
 * Revenue of the notes the account issued: only authorized ones (a cancelled note has another
 * status), in the period by issue date in São Paulo time. NFS-e by its service value; NF-e and
 * NFC-e by `vNF`, and each product line by its own share (value less discount plus freight,
 * insurance and other costs). Raw SQL over `nfse_invoices`, `nfe_documents` and
 * `nfe_document_items`, always filtered by tenant and environment (and RLS).
 */
@Injectable()
export class RevenueReportRepository extends IRevenueReportRepository {
  constructor(private readonly db: TypeOrmRepositoryHelper) {
    super();
  }

  private table(name: string): string {
    return this.db.manager().connection.getMetadata(name).tablePath;
  }

  /** The notes of the period; every query below uses all of its parameters ($1 to $6). */
  private notes(): string {
    const nfse = this.table('nfse_invoices');
    const nfe = this.table('nfe_documents');
    const range = (alias: string) =>
      `COALESCE(${alias}.issued_at, ${alias}.authorized_at) >= ($3::timestamp AT TIME ZONE '${TIME_ZONE}')
       AND COALESCE(${alias}.issued_at, ${alias}.authorized_at) < ($4::timestamp AT TIME ZONE '${TIME_ZONE}')
       AND ($5::uuid IS NULL OR ${alias}.company_id = $5::uuid)`;
    return `WITH notes AS (
      SELECT 'nfse'::text AS type, i.id, COALESCE(i.issued_at, i.authorized_at) AS at,
             i.amount::numeric AS amount,
             NULLIF(i.customer_snapshot->>'taxId', '') AS tax_id,
             NULLIF(i.customer_snapshot->>'name', '') AS name,
             NULLIF(i.service_snapshot->>'code', '') AS code,
             NULLIF(i.service_snapshot->>'description', '') AS description
        FROM ${nfse} i
       WHERE i.tenant_id = $1 AND i.environment = $2 AND i.status = 'authorized'
         AND 'nfse' = ANY($6::text[]) AND ${range('i')}
      UNION ALL
      SELECT CASE d.model WHEN 65 THEN 'nfce' ELSE 'nfe' END, d.id,
             COALESCE(d.issued_at, d.authorized_at), COALESCE((d.totals->>'vNF')::numeric, 0),
             NULLIF(d.recipient->>'taxId', ''), NULLIF(d.recipient->>'name', ''), NULL, NULL
        FROM ${nfe} d
       WHERE d.tenant_id = $1 AND d.environment = $2 AND d.status = 'authorized'
         AND (CASE d.model WHEN 65 THEN 'nfce' ELSE 'nfe' END) = ANY($6::text[]) AND ${range('d')}
    )`;
  }

  private params(
    tenantId: string,
    environment: string,
    filter: RevenueReportFilter,
  ): unknown[] {
    return [
      tenantId,
      environment,
      filter.from,
      nextDay(filter.to),
      filter.companyId,
      filter.types,
    ];
  }

  private run<T>(
    tenantId: string,
    work: (
      query: <R>(sql: string, params: unknown[]) => Promise<R[]>,
    ) => Promise<T>,
  ): Promise<T> {
    return runWithTenant(tenantId, async () => {
      requireTenantId(tenantId);
      const manager = this.db.manager();
      return work(<R>(sql: string, params: unknown[]) =>
        manager.query<R[]>(sql, params),
      );
    });
  }

  months(tenantId: string, environment: string, filter: RevenueReportFilter) {
    return this.run(tenantId, async (query) => {
      const rows = await query<Row & { month: string; type: ReportNoteType }>(
        `${this.notes()}
         SELECT to_char(at AT TIME ZONE '${TIME_ZONE}', 'YYYY-MM') AS month, type,
                count(*) AS count, round(sum(amount) * 100)::bigint AS amount_cents
           FROM notes GROUP BY 1, 2 ORDER BY 1, 2`,
        this.params(tenantId, environment, filter),
      );
      return rows.map((row) => ({
        month: row.month,
        type: row.type,
        ...amount(row),
      }));
    });
  }

  customers(
    tenantId: string,
    environment: string,
    filter: RevenueReportFilter,
    limit: number,
  ): Promise<RevenueCustomer[]> {
    return this.run(tenantId, async (query) => {
      const rows = await query<
        Row & { tax_id: string | null; name: string | null }
      >(
        `${this.notes()}
         SELECT tax_id, max(name) AS name, count(*) AS count,
                round(sum(amount) * 100)::bigint AS amount_cents
           FROM notes GROUP BY tax_id
          ORDER BY sum(amount) DESC, max(name) ASC NULLS LAST LIMIT ${Math.max(1, Math.floor(limit))}`,
        this.params(tenantId, environment, filter),
      );
      return rows.map((row) => ({
        taxId: row.tax_id,
        name: row.name,
        ...amount(row),
      }));
    });
  }

  items(
    tenantId: string,
    environment: string,
    filter: RevenueReportFilter,
    limit: number,
  ): Promise<RevenueItem[]> {
    const lines = this.table('nfe_document_items');
    return this.run(tenantId, async (query) => {
      const rows = await query<
        Row & {
          kind: 'service' | 'product';
          code: string | null;
          description: string | null;
          quantity: string;
        }
      >(
        `${this.notes()}, lines AS (
           SELECT 'service'::text AS kind, code, description, 1::numeric AS quantity, id, amount
             FROM notes WHERE type = 'nfse'
           UNION ALL
           SELECT 'product', it.code, it.description, it.quantity, n.id,
                  it.total - it.discount + it.freight + it.insurance + it.other
             FROM notes n
             JOIN ${lines} it ON it.document_id = n.id AND it.tenant_id = $1
            WHERE n.type IN ('nfe', 'nfce')
         )
         SELECT kind, code, description, sum(quantity) AS quantity,
                count(DISTINCT id) AS count, round(sum(amount) * 100)::bigint AS amount_cents
           FROM lines GROUP BY kind, code, description
          ORDER BY sum(amount) DESC, description ASC NULLS LAST LIMIT ${Math.max(1, Math.floor(limit))}`,
        this.params(tenantId, environment, filter),
      );
      return rows.map((row) => ({
        kind: row.kind,
        code: row.code,
        description: row.description,
        quantity: Number(row.quantity),
        ...amount(row),
      }));
    });
  }

  /**
   * NFS-e: the ISS and the withholdings of the last calculation stored for each note. NF-e and
   * NFC-e: the approximate taxes and the Simples credit the fiscal engine put on each item.
   */
  taxes(
    tenantId: string,
    environment: string,
    filter: RevenueReportFilter,
  ): Promise<ReportTaxes> {
    const snapshots = this.table('invoice_fiscal_snapshots');
    const lines = this.table('nfe_document_items');
    return this.run(tenantId, async (query) => {
      const [service] = await query<{
        iss: string | null;
        iss_withheld: string | null;
        federal_withheld: string | null;
        missing: string;
      }>(
        `${this.notes()}
         SELECT round(sum(s.iss_amount) * 100)::bigint AS iss,
                round(sum(w.iss) * 100)::bigint AS iss_withheld,
                round(sum(w.federal) * 100)::bigint AS federal_withheld,
                count(*) FILTER (WHERE s.invoice_id IS NULL) AS missing
           FROM notes n
           LEFT JOIN LATERAL (
             SELECT f.invoice_id, f.iss_amount, f.result
               FROM ${snapshots} f
              WHERE f.invoice_id = n.id AND f.tenant_id = $1
              ORDER BY f.attempt DESC LIMIT 1
           ) s ON true
           LEFT JOIN LATERAL (
             SELECT sum((e->>'amount')::numeric) FILTER (WHERE e->>'tax' = 'ISS') AS iss,
                    sum((e->>'amount')::numeric) FILTER (WHERE e->>'tax' <> 'ISS') AS federal
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(s.result->'withholdings') = 'array'
                      THEN s.result->'withholdings' ELSE '[]'::jsonb END
               ) e
           ) w ON true
          WHERE n.type = 'nfse'`,
        this.params(tenantId, environment, filter),
      );
      const [product] = await query<{
        approximate: string | null;
        credit: string | null;
      }>(
        `${this.notes()}
         SELECT round(sum((it.fiscal_calc->>'vTotTrib')::numeric) * 100)::bigint AS approximate,
                round(sum((it.fiscal_calc->>'vCredICMSSN')::numeric) * 100)::bigint AS credit
           FROM notes n
           JOIN ${lines} it ON it.document_id = n.id AND it.tenant_id = $1
          WHERE n.type IN ('nfe', 'nfce')`,
        this.params(tenantId, environment, filter),
      );
      return {
        nfse: {
          issCents: Number(service?.iss ?? 0),
          issWithheldCents: Number(service?.iss_withheld ?? 0),
          federalWithheldCents: Number(service?.federal_withheld ?? 0),
          notesWithoutCalculation: Number(service?.missing ?? 0),
        },
        products: {
          approximateTaxesCents: Number(product?.approximate ?? 0),
          simplesCreditCents: Number(product?.credit ?? 0),
        },
      };
    });
  }

  companyRegime(
    tenantId: string,
    companyId: string,
  ): Promise<CompanyRegime | null> {
    const profiles = this.table('company_fiscal_profiles');
    return this.run(tenantId, async (query) => {
      const [row] = await query<{ tax_regime: CompanyRegime }>(
        `SELECT p.tax_regime FROM ${profiles} p
          WHERE p.tenant_id = $1 AND p.company_id = $2::uuid
            AND p.valid_from <= (now() AT TIME ZONE 'America/Sao_Paulo')::date
            AND (p.valid_until IS NULL OR p.valid_until > (now() AT TIME ZONE 'America/Sao_Paulo')::date)
          ORDER BY p.valid_from DESC LIMIT 1`,
        [tenantId, companyId],
      );
      return row?.tax_regime ?? null;
    });
  }
}
