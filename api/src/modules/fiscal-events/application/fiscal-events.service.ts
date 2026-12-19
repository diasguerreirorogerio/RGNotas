import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import {
  FiscalEventsRepository,
  type FiscalEventFilter,
  type FiscalEventScope,
} from '../domain/fiscal-event';

const DAY_MS = 86_400_000;
/** São Paulo has no daylight saving time since 2019. */
const SAO_PAULO_OFFSET = '-03:00';

/** A `YYYY-MM-DD` day as the instant its São Paulo midnight starts. */
export function dayStart(value: string, field: string): Date {
  const date = new Date(`${value}T00:00:00${SAO_PAULO_OFFSET}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()))
    throw new UnprocessableEntityException({
      code: 'FISCAL_EVENTS_PERIOD_INVALID',
      message: `Data inválida em ${field}`,
    });
  return date;
}

export interface FiscalEventsQuery extends Omit<
  FiscalEventFilter,
  'from' | 'to'
> {
  /** YYYY-MM-DD, São Paulo; both days included. */
  from?: string;
  to?: string;
}

/** Painel de eventos: what happened to the notes of the company, issued or received. Read only. */
@Injectable()
export class FiscalEventsService {
  constructor(private readonly repository: FiscalEventsRepository) {}

  /** Replaced in tests. */
  clock: () => Date = () => new Date();

  async list(scope: FiscalEventScope, query: FiscalEventsQuery) {
    const from = query.from ? dayStart(query.from, 'from') : undefined;
    const to = query.to
      ? new Date(dayStart(query.to, 'to').getTime() + DAY_MS)
      : undefined;
    if (from && to && to <= from)
      throw new UnprocessableEntityException({
        code: 'FISCAL_EVENTS_PERIOD_INVALID',
        message: 'O fim do período vem antes do início',
      });
    return await this.repository.list(scope, { ...query, from, to });
  }

  /** The counters, and whether the company gets the daily summary by e-mail. */
  async summary(scope: FiscalEventScope) {
    const [counters, digest] = await Promise.all([
      this.repository.summary(scope, this.clock()),
      this.repository.digestEnabled(scope),
    ]);
    return { ...counters, digest };
  }

  /** "Resumo diário por e-mail": on or off for the company. Only live companies get it sent. */
  async setDigest(scope: FiscalEventScope, enabled: boolean) {
    await this.repository.setDigest(scope, enabled);
    return { digest: enabled };
  }
}
