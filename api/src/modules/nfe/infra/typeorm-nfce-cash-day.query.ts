import { Injectable } from '@nestjs/common';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import type { CashDayNote } from '../domain/nfce-cash-day';
import type { NfePaymentSnapshot } from '../domain/nfe-document';
import type { NfeStatus } from '../domain/nfe-status';
import { NfeDocumentOrmEntity } from './nfe-document.orm-entity';

/** More NFC-e than this in one day of one company is not a register: the closing refuses it. */
export const CASH_DAY_MAX_NOTES = 20_000;

export interface CashDayScope {
  tenantId: string;
  companyId: string;
  environment: ExecutionEnvironment;
  /** YYYY-MM-DD, São Paulo time. */
  date: string;
}

/**
 * The NFC-e (model 65) of one company issued on one day in São Paulo, any status. A note still in
 * the queue has no `issued_at` yet: its creation counts.
 */
@Injectable()
export class TypeormNfceCashDayQuery {
  constructor(private readonly db: TypeOrmRepositoryHelper) {}

  notes(scope: CashDayScope): Promise<CashDayNote[]> {
    return runWithTenant(scope.tenantId, async () => {
      const rows = await this.db
        .repository(NfeDocumentOrmEntity)
        .createQueryBuilder('doc')
        .select(['doc.status', 'doc.number', 'doc.totals', 'doc.payment'])
        .where('doc.tenant_id = :tenantId', { tenantId: scope.tenantId })
        .andWhere('doc.company_id = :companyId', { companyId: scope.companyId })
        .andWhere('doc.environment = :environment', {
          environment: scope.environment,
        })
        .andWhere('doc.model = 65')
        .andWhere(
          // Not `:date`: TypeORM would also read the `::date` cast as that parameter.
          "(COALESCE(doc.issued_at, doc.created_at) AT TIME ZONE 'America/Sao_Paulo')::date = CAST(:day AS date)",
          { day: scope.date },
        )
        .limit(CASH_DAY_MAX_NOTES + 1)
        .getMany();
      return rows.map((row) => ({
        status: row.status as NfeStatus,
        number: row.number,
        total: String((row.totals as { vNF?: string }).vNF ?? '0.00'),
        payment: (row.payment as unknown as NfePaymentSnapshot) ?? null,
      }));
    });
  }
}
