import { Injectable } from '@nestjs/common';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { requireTenantId } from '@/infra/persistence/typeorm/tenant-scope';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { InvoiceOrmEntity } from '@/modules/invoice/infra/invoice.orm-entity';
import { NfeDocumentItemOrmEntity } from '@/modules/nfe/infra/nfe-document-item.orm-entity';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import { PortalDocumentOrmEntity } from '@/modules/portal-sync/infra/portal-document.orm-entity';
import { toCents } from '../domain/mei-limit';
import {
  isIndustryCfop,
  MeiReportRepository,
  zeroActivities,
  type MeiActivityCents,
} from '../domain/mei-report';
import { MeiMonthlyUnbilledOrmEntity } from './mei-monthly-unbilled.orm-entity';
import { PortalIssuedNoteOrmEntity } from './portal-issued-note.orm-entity';

const TIME_ZONE = 'America/Sao_Paulo';

/** Month (1 to 12, America/Sao_Paulo) of a timestamp column, as SQL. */
const monthOf = (column: string) =>
  `EXTRACT(MONTH FROM (${column} AT TIME ZONE '${TIME_ZONE}'))::int`;

/**
 * The monthly report of a MEI, read from the notes of other modules (raw SQL, one query per source)
 * and from the "sold without a note" table this module owns. Only the live environment is counted.
 */
@Injectable()
export class TypeOrmMeiReportRepository extends MeiReportRepository {
  constructor(private readonly db: TypeOrmRepositoryHelper) {
    super();
  }

  private table(entity: new () => object): string {
    return this.db.manager().connection.getMetadata(entity).tablePath;
  }

  companyIsLive(tenantId: string, companyId: string): Promise<boolean> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.db
        .manager()
        .query<Array<{ live: boolean }>>(
          `SELECT c.environment = 'live' AS live FROM ${this.table(CompanyOrmEntity)} c
           WHERE c.id = $2 AND c.tenant_id = $1`,
          [tenantId, companyId],
        );
      return rows[0]?.live === true;
    });
  }

  withNote(
    tenantId: string,
    companyId: string,
    year: number,
    cancelEventTypes: readonly string[],
  ): Promise<Map<number, MeiActivityCents>> {
    return runWithTenant(tenantId, async () => {
      requireTenantId(tenantId);
      const invoices = this.table(InvoiceOrmEntity);
      const documents = this.table(NfeDocumentOrmEntity);
      const items = this.table(NfeDocumentItemOrmEntity);
      const notes = this.table(PortalIssuedNoteOrmEntity);
      const portal = this.table(PortalDocumentOrmEntity);
      const start = `${year}-01-01`;
      const end = `${year + 1}-01-01`;
      const within = (column: string) =>
        `${column} >= ($3::timestamp AT TIME ZONE '${TIME_ZONE}') AND ${column} < ($4::timestamp AT TIME ZONE '${TIME_ZONE}')`;
      const manager = this.db.manager();
      const services = await manager.query<
        Array<{ month: number; amount: string }>
      >(
        `SELECT month, SUM(amount)::text AS amount FROM (
           SELECT ${monthOf('COALESCE(i.issued_at, i.authorized_at)')} AS month, i.amount AS amount
           FROM ${invoices} i
           WHERE i.tenant_id = $1 AND i.company_id = $2 AND i.environment = 'live' AND i.status = 'authorized'
             AND ${within('COALESCE(i.issued_at, i.authorized_at)')}
           UNION ALL
           SELECT ${monthOf('n.issued_at')}, n.amount
           FROM ${notes} n
           WHERE n.tenant_id = $1 AND n.company_id = $2 AND n.environment = 'live'
             AND ${within('n.issued_at')}
             AND NOT EXISTS (SELECT 1 FROM ${invoices} i
               WHERE i.tenant_id = n.tenant_id AND i.company_id = n.company_id AND i.access_key = n.access_key)
             AND NOT EXISTS (SELECT 1 FROM ${portal} p
               WHERE p.company_id = n.company_id AND p.environment = n.environment AND p.access_key = n.access_key
                 AND p.document_type = 'EVENTO' AND p.event_type = ANY($5::text[]))
         ) s GROUP BY month`,
        [tenantId, companyId, start, end, [...cancelEventTypes]],
      );
      // Each item is worth what it adds to the vNF: goods less discount plus freight, insurance and other.
      const goods = await manager.query<
        Array<{ month: number; cfop: string; amount: string }>
      >(
        `SELECT ${monthOf('COALESCE(d.issued_at, d.authorized_at)')} AS month, it.cfop AS cfop,
                SUM(it.total - it.discount + it.freight + it.insurance + it.other)::text AS amount
         FROM ${documents} d
         JOIN ${items} it ON it.document_id = d.id AND it.tenant_id = d.tenant_id
         WHERE d.tenant_id = $1 AND d.company_id = $2 AND d.environment = 'live' AND d.status = 'authorized'
           AND d.tp_nf = 1 AND d.fin_nfe IN (1, 2)
           AND ${within('COALESCE(d.issued_at, d.authorized_at)')}
         GROUP BY 1, 2`,
        [tenantId, companyId, start, end],
      );
      const byMonth = new Map<number, MeiActivityCents>();
      const of = (month: number) => {
        const found = byMonth.get(month) ?? zeroActivities();
        byMonth.set(month, found);
        return found;
      };
      for (const row of services)
        of(Number(row.month)).services += toCents(Number(row.amount));
      for (const row of goods) {
        const month = of(Number(row.month));
        const cents = toCents(Number(row.amount));
        if (isIndustryCfop(row.cfop)) month.industry += cents;
        else month.commerce += cents;
      }
      return byMonth;
    });
  }

  withoutNote(
    tenantId: string,
    companyId: string,
    year: number,
  ): Promise<Map<number, MeiActivityCents>> {
    return runWithTenant(tenantId, async () => {
      const rows = await this.db
        .repository(MeiMonthlyUnbilledOrmEntity)
        .find({ where: { tenantId, companyId, year } });
      return new Map(
        rows.map((row) => [
          row.month,
          {
            commerce: toCents(Number(row.commerce)),
            industry: toCents(Number(row.industry)),
            services: toCents(Number(row.services)),
          },
        ]),
      );
    });
  }

  setWithoutNote(
    tenantId: string,
    companyId: string,
    year: number,
    month: number,
    cents: MeiActivityCents,
  ): Promise<void> {
    return runWithTenant(tenantId, async () => {
      const reais = (value: number) => (value / 100).toFixed(2);
      await this.db.manager().query(
        `INSERT INTO ${this.table(MeiMonthlyUnbilledOrmEntity)} (tenant_id, company_id, year, month, commerce, industry, services)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, year, month) DO UPDATE
           SET commerce = EXCLUDED.commerce, industry = EXCLUDED.industry, services = EXCLUDED.services, updated_at = now()`,
        [
          tenantId,
          companyId,
          year,
          month,
          reais(cents.commerce),
          reais(cents.industry),
          reais(cents.services),
        ],
      );
    });
  }
}
