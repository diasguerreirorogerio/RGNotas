import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { DateTime } from 'luxon';
import { CompanyService } from '@/modules/company/application/company.service';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import { summarizeCashDay, type CashDaySummary } from '../domain/nfce-cash-day';
import {
  CASH_DAY_MAX_NOTES,
  TypeormNfceCashDayQuery,
} from '../infra/typeorm-nfce-cash-day.query';

const ZONE = 'America/Sao_Paulo';

export interface NfceCashClosing extends CashDaySummary {
  companyId: string;
  /** YYYY-MM-DD, São Paulo time. */
  date: string;
  /** When this summary was made: the day may still be open. */
  generatedAt: string;
}

/** The cash closing of the quick sale: the NFC-e of one company on one day. Read-only. */
@Injectable()
export class NfceCashClosingService {
  constructor(
    private readonly companies: CompanyService,
    private readonly query: TypeormNfceCashDayQuery,
  ) {}

  async close(
    companyId: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    date: string | undefined,
  ): Promise<NfceCashClosing> {
    const day = dayOf(date);
    await this.companies.findById(companyId, tenantId, environment);
    const notes = await this.query.notes({
      tenantId,
      companyId,
      environment,
      date: day,
    });
    if (notes.length > CASH_DAY_MAX_NOTES)
      throw new UnprocessableEntityException({
        code: 'NFCE_CASH_DAY_TOO_LARGE',
        message: `More than ${CASH_DAY_MAX_NOTES} NFC-e on this day`,
      });
    return {
      companyId,
      date: day,
      generatedAt: new Date().toISOString(),
      ...summarizeCashDay(notes),
    };
  }
}

/** The day asked, or today in São Paulo; never a day in the future. */
function dayOf(date: string | undefined): string {
  const today = DateTime.now().setZone(ZONE).toISODate()!;
  if (date === undefined || date === '') return today;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? DateTime.fromISO(date, { zone: ZONE })
    : null;
  if (!parsed?.isValid || date > today)
    throw new UnprocessableEntityException({
      code: 'NFCE_CASH_DATE_INVALID',
      message: 'date must be a past or current day, YYYY-MM-DD',
    });
  return date;
}
