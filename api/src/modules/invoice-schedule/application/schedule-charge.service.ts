import { HttpException, Injectable, Logger } from '@nestjs/common';
import { PixChargeService } from '@/modules/receivables/application/pix-charge.service';
import { BillableDocumentReader } from '@/modules/receivables/domain/receivable';
import {
  InvoiceScheduleRepository,
  type PendingScheduleCharge,
} from '../domain/invoice-schedule.repository';

/** A note that can be charged (an NFC-e in contingency is valid too). */
const CHARGEABLE = new Set(['authorized', 'contingency_pending']);
/** A note that will never be authorized: its charge is skipped. */
const FINAL = new Set([
  'rejected',
  'denied',
  'failed',
  'cancelling',
  'cancelled',
  'discarded',
]);
/** A note still not authorized after this long is given up on (manual review, a portal outage). */
export const SCHEDULE_CHARGE_MAX_WAIT_MS = 7 * 86_400_000;
const PAGE = 100;

export interface ScheduleChargeSummary {
  created: number;
  skipped: number;
  failed: number;
  waiting: number;
}

/**
 * The Pix charge of each note a schedule issued with `pixCharge` on: once the note is authorized,
 * the same charge "Cobrar com Pix" makes (the company's Woovi or Efí account), e-mailed to the
 * customer and with reminders as the schedule says. Runs in the worker every few minutes.
 */
@Injectable()
export class ScheduleChargeService {
  private readonly logger = new Logger(ScheduleChargeService.name);

  constructor(
    private readonly repo: InvoiceScheduleRepository,
    private readonly documents: BillableDocumentReader,
    private readonly charges: PixChargeService,
  ) {}

  /** The clock (tests replace it). */
  now(): Date {
    return new Date();
  }

  async runPending(): Promise<ScheduleChargeSummary> {
    const summary: ScheduleChargeSummary = {
      created: 0,
      skipped: 0,
      failed: 0,
      waiting: 0,
    };
    let after: string | undefined;
    for (;;) {
      const page = await this.repo.listPendingCharges(PAGE, after);
      for (const item of page) summary[await this.chargeOne(item)] += 1;
      if (page.length < PAGE) return summary;
      after = page[page.length - 1].runId;
    }
  }

  private async chargeOne(
    item: PendingScheduleCharge,
  ): Promise<keyof ScheduleChargeSummary> {
    const finish = async (
      status: 'created' | 'skipped' | 'failed',
      error: string | null,
    ) => {
      await this.repo.setChargeStatus(item.runId, item.tenantId, status, error);
      return status;
    };
    const tooOld =
      this.now().getTime() - item.createdAt.getTime() >
      SCHEDULE_CHARGE_MAX_WAIT_MS;
    try {
      if (!item.pixCharge) return await finish('skipped', 'Cobrança desligada');
      const doc = await this.documents.find(
        item.invoiceId,
        item.tenantId,
        item.environment,
      );
      if (!doc) return await finish('skipped', 'Nota não encontrada');
      if (FINAL.has(doc.status))
        return await finish('skipped', `Nota ${doc.status}`);
      if (!CHARGEABLE.has(doc.status)) {
        if (tooOld)
          return await finish('failed', 'A nota não foi autorizada em 7 dias');
        return 'waiting';
      }
      await this.charges.create(
        item.invoiceId,
        item.tenantId,
        item.environment,
        {
          dueDays: item.pixCharge.dueDays,
          sendEmail: item.pixCharge.sendEmail,
          remind: item.pixCharge.remind,
        },
      );
      return await finish('created', null);
    } catch (error) {
      // A refusal (no Pix account, no e-mail, provider said no) is final; anything else is retried.
      if (error instanceof HttpException) {
        const body = error.getResponse() as { code?: string; message?: string };
        return finish(
          'failed',
          [body.code, body.message ?? error.message].filter(Boolean).join(': '),
        );
      }
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn({
        event: 'schedule_charge_retry',
        runId: item.runId,
        tenantId: item.tenantId,
        error: message,
      });
      if (tooOld) return finish('failed', message);
      return 'waiting';
    }
  }
}
