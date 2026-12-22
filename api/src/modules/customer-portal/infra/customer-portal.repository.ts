import { Injectable } from '@nestjs/common';
import { IsNull } from 'typeorm';
import {
  runAsSystem,
  runWithTenant,
} from '@/infra/persistence/typeorm/tenant-context.storage';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { InvoiceOrmEntity } from '@/modules/invoice/infra/invoice.orm-entity';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import { InvoiceReceivableOrmEntity } from '@/modules/receivables/infra/invoice-receivable.orm-entity';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  CustomerPortalRepository,
  type CustomerPortalLink,
  type PortalCustomerData,
  type PortalDocument,
  type PortalDocumentKind,
  type PortalReceivable,
} from '../domain/customer-portal';
import { CustomerPortalLinkOrmEntity } from './customer-portal-link.orm-entity';

const toLink = (row: CustomerPortalLinkOrmEntity): CustomerPortalLink => ({
  tenantId: row.tenantId,
  environment: row.environment as ExecutionEnvironment,
  companyId: row.companyId,
  taxId: row.taxId,
  tokenHash: row.tokenHash,
  tokenCiphertext: row.tokenCiphertext,
});

const cents = (reais: string | number) => Math.round(Number(reais) * 100);

@Injectable()
export class TypeOrmCustomerPortalRepository extends CustomerPortalRepository {
  constructor(private readonly db: TypeOrmRepositoryHelper) {
    super();
  }

  private repo() {
    return this.db.repository(CustomerPortalLinkOrmEntity);
  }

  private table(entity: new () => object): string {
    return this.db.manager().connection.getMetadata(entity).tablePath;
  }

  findActive(
    tenantId: string,
    companyId: string,
    taxId: string,
  ): Promise<CustomerPortalLink | null> {
    return runWithTenant(tenantId, async () => {
      const row = await this.repo().findOne({
        where: { tenantId, companyId, taxId, revokedAt: IsNull() },
      });
      return row ? toLink(row) : null;
    });
  }

  insert(link: CustomerPortalLink): Promise<boolean> {
    return runWithTenant(link.tenantId, async () => {
      const result = await this.repo()
        .createQueryBuilder()
        .insert()
        .values({
          tenantId: link.tenantId,
          environment: link.environment,
          companyId: link.companyId,
          taxId: link.taxId,
          tokenHash: link.tokenHash,
          tokenCiphertext: link.tokenCiphertext,
        })
        .orIgnore()
        .returning('id')
        .execute();
      return Array.isArray(result.raw) && result.raw.length > 0;
    });
  }

  revokeActive(
    tenantId: string,
    companyId: string,
    taxId: string,
  ): Promise<void> {
    return runWithTenant(tenantId, async () => {
      await this.repo()
        .createQueryBuilder()
        .update()
        .set({ revokedAt: () => 'now()' })
        .where(
          'tenant_id = :tenantId AND company_id = :companyId AND tax_id = :taxId AND revoked_at IS NULL',
          { tenantId, companyId, taxId },
        )
        .execute();
    });
  }

  findActiveByTokenHash(tokenHash: string): Promise<CustomerPortalLink | null> {
    return runAsSystem('customer-portal', async () => {
      const row = await this.repo().findOne({
        where: { tokenHash, revokedAt: IsNull() },
      });
      return row ? toLink(row) : null;
    });
  }

  customerData(
    link: CustomerPortalLink,
    since: Date,
    limit: number,
  ): Promise<PortalCustomerData | null> {
    return runWithTenant(link.tenantId, async () => {
      const manager = this.db.manager();
      const params = [
        link.tenantId,
        link.companyId,
        link.environment,
        link.taxId,
        since,
        limit,
      ];
      const [company] = await manager.query<
        Array<{ legal_name: string; trade_name: string | null }>
      >(
        `SELECT legal_name, trade_name FROM ${this.table(CompanyOrmEntity)}
         WHERE tenant_id = $1 AND id = $2 AND environment = $3 AND deleted_at IS NULL`,
        params.slice(0, 3),
      );
      if (!company) return null;
      const rows = await manager.query<
        Array<{
          kind: PortalDocumentKind;
          id: string;
          number: string | null;
          issued_at: Date | null;
          amount: string;
          status: 'authorized' | 'cancelled';
          name: string | null;
        }>
      >(
        `(SELECT 'nfse' AS kind, i.id, i.nfse_number::text AS number, COALESCE(i.issued_at, i.authorized_at) AS issued_at,
                 i.amount::text AS amount, i.status, i.customer_snapshot->>'name' AS name
          FROM ${this.table(InvoiceOrmEntity)} i
          WHERE i.tenant_id = $1 AND i.company_id = $2 AND i.environment = $3
            AND i.status IN ('authorized', 'cancelled')
            AND upper(regexp_replace(COALESCE(i.customer_snapshot->>'taxId', ''), '[^0-9A-Za-z]', '', 'g')) = $4
            AND COALESCE(i.issued_at, i.authorized_at, i.created_at) >= $5)
         UNION ALL
         (SELECT CASE WHEN d.model = 65 THEN 'nfce' ELSE 'nfe' END, d.id, d.number::text, COALESCE(d.issued_at, d.authorized_at),
                 COALESCE(d.totals->>'vNF', '0'), d.status, d.recipient->>'name'
          FROM ${this.table(NfeDocumentOrmEntity)} d
          WHERE d.tenant_id = $1 AND d.company_id = $2 AND d.environment = $3
            AND d.status IN ('authorized', 'cancelled') AND d.tp_nf = 1
            AND upper(COALESCE(d.recipient->>'taxId', '')) = $4
            AND COALESCE(d.issued_at, d.authorized_at, d.created_at) >= $5)
         ORDER BY issued_at DESC NULLS LAST
         LIMIT $6`,
        params,
      );
      const documents: PortalDocument[] = rows.map((r) => ({
        kind: r.kind,
        id: r.id,
        number: r.number,
        issuedAt: r.issued_at ? new Date(r.issued_at) : null,
        amountCents: cents(r.amount),
        status: r.status,
      }));
      const ids = documents.map((d) => d.id);
      const open = ids.length
        ? await manager.query<
            Array<{
              document_id: string;
              document_type: PortalDocumentKind;
              document_number: string | null;
              amount_cents: string;
              due_date: string;
              pix_br_code: string | null;
              pix_payment_link: string | null;
              billet_barcode: string | null;
              billet_link: string | null;
            }>
          >(
            `SELECT document_id, document_type, document_number, amount_cents::text, to_char(due_date, 'YYYY-MM-DD') AS due_date,
                    pix_br_code, pix_payment_link, billet_barcode, billet_link
             FROM ${this.table(InvoiceReceivableOrmEntity)}
             WHERE tenant_id = $1 AND company_id = $2 AND environment = $3 AND status = 'open'
               AND document_id = ANY($4::uuid[])
             ORDER BY due_date`,
            [link.tenantId, link.companyId, link.environment, ids],
          )
        : [];
      const receivables: PortalReceivable[] = open.map((r) => ({
        documentId: r.document_id,
        documentType: r.document_type,
        documentNumber: r.document_number,
        amountCents: Number(r.amount_cents),
        dueDate: r.due_date,
        pixBrCode: r.pix_br_code,
        pixPaymentLink: r.pix_payment_link,
        billetBarcode: r.billet_barcode,
        billetLink: r.billet_link,
      }));
      return {
        companyName: company.trade_name || company.legal_name,
        customerName: rows.find((r) => r.name)?.name ?? null,
        documents,
        receivables,
      };
    });
  }
}
