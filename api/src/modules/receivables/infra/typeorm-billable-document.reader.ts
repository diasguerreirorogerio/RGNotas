import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { InvoiceOrmEntity } from '@/modules/invoice/infra/invoice.orm-entity';
import { NfeDocumentOrmEntity } from '@/modules/nfe/infra/nfe-document.orm-entity';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  BillableDocumentReader,
  type BillableDocument,
} from '../domain/receivable';

interface Row {
  type: 'nfse' | 'nfe' | 'nfce';
  id: string;
  company_id: string;
  company_name: string;
  status: string;
  number: string | null;
  total: string;
  customer_name: string | null;
  customer_tax_id: string | null;
  customer_email: string | null;
}

const cents = (value: string): number => Math.round(Number(value) * 100);

/** Reads the note to charge from the NFS-e or the NF-e/NFC-e table, whichever has the id. */
@Injectable()
export class TypeormBillableDocumentReader extends BillableDocumentReader {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  find(
    id: string,
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<BillableDocument | null> {
    const invoices = this.dataSource.getMetadata(InvoiceOrmEntity).tablePath;
    const nfe = this.dataSource.getMetadata(NfeDocumentOrmEntity).tablePath;
    const companies = this.dataSource.getMetadata(CompanyOrmEntity).tablePath;
    return runWithTenant(tenantId, async () => {
      const rows = await this.dataSource.query<Row[]>(
        `SELECT 'nfse' AS type, i.id, i.company_id, COALESCE(NULLIF(c.trade_name, ''), c.legal_name) AS company_name,
                i.status, i.nfse_number::text AS number,
                (i.amount - COALESCE((i.service_snapshot->>'discount')::numeric, 0))::text AS total,
                i.customer_snapshot->>'name' AS customer_name, i.customer_snapshot->>'taxId' AS customer_tax_id,
                i.customer_snapshot->>'email' AS customer_email
           FROM ${invoices} i JOIN ${companies} c ON c.id = i.company_id
          WHERE i.id = $1 AND i.tenant_id = $2 AND i.environment = $3
         UNION ALL
         SELECT CASE WHEN d.model = 65 THEN 'nfce' ELSE 'nfe' END, d.id, d.company_id,
                COALESCE(NULLIF(c.trade_name, ''), c.legal_name), d.status, d.number::text,
                d.totals->>'vNF', NULLIF(d.recipient->>'name', ''), d.recipient->>'taxId', d.recipient->>'email'
           FROM ${nfe} d JOIN ${companies} c ON c.id = d.company_id
          WHERE d.id = $1 AND d.tenant_id = $2 AND d.environment = $3`,
        [id, tenantId, environment],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        type: row.type,
        id: row.id,
        tenantId,
        environment,
        companyId: row.company_id,
        companyName: row.company_name,
        status: row.status,
        number: row.number,
        totalCents: cents(row.total),
        customer: {
          name: row.customer_name,
          taxId: row.customer_tax_id,
          email: row.customer_email,
        },
      };
    });
  }
}
