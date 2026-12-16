import { Injectable } from '@nestjs/common';
import { CompanyOrmEntity } from '@/modules/company/infra/company.orm-entity';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { requireTenantId } from '@/infra/persistence/typeorm/tenant-scope';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import { CORRECTION_TP_EVENTO } from '../domain/nfe-event';
import type { HomologationTests } from '../application/nfe-production-readiness';
import { NfeDocumentEventOrmEntity } from './nfe-document-event.orm-entity';
import { NfeDocumentOrmEntity } from './nfe-document.orm-entity';
import { NfeInutilizationOrmEntity } from './nfe-inutilization.orm-entity';

/**
 * What the company (by CNPJ/CPF) already did in homologação: authorized, cancelled and corrected
 * notes per model, and approved inutilizations. Counts only; the readiness list only asks "> 0".
 */
@Injectable()
export class NfeHomologationTestsQuery {
  constructor(private readonly db: TypeOrmRepositoryHelper) {}

  private table(entity: new () => object): string {
    return this.db.manager().connection.getMetadata(entity).tablePath;
  }

  count(tenantId: string, taxId: string): Promise<HomologationTests> {
    return runWithTenant(tenantId, async () => {
      requireTenantId(tenantId);
      const companies = this.table(CompanyOrmEntity);
      const documents = this.table(NfeDocumentOrmEntity);
      const events = this.table(NfeDocumentEventOrmEntity);
      const inutilizations = this.table(NfeInutilizationOrmEntity);
      const rows: Array<Record<string, string | number>> = await this.db
        .manager()
        .query(
          `WITH co AS (
             SELECT id FROM ${companies}
              WHERE tenant_id = $1 AND environment = 'test' AND tax_id = $2
           ),
           docs AS (
             SELECT d.id, d.model, d.status FROM ${documents} d
              WHERE d.tenant_id = $1 AND d.environment = 'test'
                AND d.company_id IN (SELECT id FROM co)
           )
           SELECT
             (SELECT count(*) FROM docs WHERE model = 55 AND status IN ('authorized', 'cancelling', 'cancelled')) AS nfe_authorized,
             (SELECT count(*) FROM docs WHERE model = 55 AND status = 'cancelled') AS nfe_cancelled,
             (SELECT count(*) FROM ${events} e JOIN docs ON docs.id = e.document_id
               WHERE e.tenant_id = $1 AND docs.model = 55 AND e.tp_evento = $3 AND e.status = 'registered') AS nfe_corrected,
             (SELECT count(*) FROM docs WHERE model = 65 AND status IN ('authorized', 'cancelling', 'cancelled')) AS nfce_authorized,
             (SELECT count(*) FROM docs WHERE model = 65 AND status = 'cancelled') AS nfce_cancelled,
             (SELECT count(*) FROM ${inutilizations} i
               WHERE i.tenant_id = $1 AND i.environment = 'test' AND i.status = 'homologada'
                 AND i.company_id IN (SELECT id FROM co)) AS voided`,
          [tenantId, taxId, CORRECTION_TP_EVENTO],
        );
      const row = rows[0] ?? {};
      const n = (key: string) => Number(row[key] ?? 0);
      return {
        nfeAuthorized: n('nfe_authorized'),
        nfeCancelled: n('nfe_cancelled'),
        nfeCorrected: n('nfe_corrected'),
        nfceAuthorized: n('nfce_authorized'),
        nfceCancelled: n('nfce_cancelled'),
        voided: n('voided'),
      };
    });
  }
}
