import { Injectable, Logger } from '@nestjs/common';
import { receivableReminderEmail } from '@/infra/external/email/email-templates';
import { EmailService } from '@/modules/email/application/email.service';
import { formatBrl } from '@/shared/utils/currency';
import {
  BillableDocumentReader,
  ReceivablesRepository,
  type Receivable,
  type ReminderStage,
} from '../domain/receivable';
import {
  DOCUMENT_LABEL,
  PixChargeService,
  dueDateFrom,
} from './pix-charge.service';

/** Overdue reminders go only for charges at most this many days late (no spam for old debts). */
export const OVERDUE_REMINDER_MAX_DAYS = 30;
export const OVERDUE_REMINDER_AFTER_DAYS = 3;

/** Which reminder is due today for a receivable due on `dueDate`, or null. */
export function reminderStageFor(
  dueDate: string,
  today: string,
  sent: ReminderStage,
): Exclude<ReminderStage, 0> | null {
  const day = (iso: string) => Date.parse(`${iso}T12:00:00Z`) / 86_400_000;
  const late = Math.round(day(today) - day(dueDate));
  const stage: Exclude<ReminderStage, 0> | null =
    late === -1
      ? 1
      : late === 0
        ? 2
        : late >= OVERDUE_REMINDER_AFTER_DAYS &&
            late <= OVERDUE_REMINDER_MAX_DAYS
          ? 3
          : null;
  return stage !== null && stage > sent ? stage : null;
}

const brDate = (iso: string): string => iso.split('-').reverse().join('/');

/**
 * Once a day: e-mails the customers of open receivables that asked for reminders, a day before the
 * due date, on the due day and 3 days after it. Each reminder is claimed in the database before it
 * is queued, so two runs never send it twice.
 */
@Injectable()
export class ReceivableRemindersService {
  private readonly logger = new Logger(ReceivableRemindersService.name);

  constructor(
    private readonly repo: ReceivablesRepository,
    private readonly documents: BillableDocumentReader,
    private readonly charges: PixChargeService,
    private readonly email: EmailService,
  ) {}

  async remindTenant(tenantId: string): Promise<number> {
    const now = this.charges.now();
    const today = dueDateFrom(now, 0);
    const due = await this.repo.remindable(
      tenantId,
      dueDateFrom(now, -OVERDUE_REMINDER_MAX_DAYS),
      dueDateFrom(now, 1),
    );
    let sent = 0;
    for (const receivable of due) {
      const stage = reminderStageFor(
        receivable.dueDate,
        today,
        receivable.reminderStage,
      );
      if (!stage || !receivable.customerEmail) continue;
      if (await this.send(receivable, stage, now)) sent++;
    }
    return sent;
  }

  private async send(
    receivable: Receivable,
    stage: Exclude<ReminderStage, 0>,
    now: Date,
  ): Promise<boolean> {
    const doc = await this.documents.find(
      receivable.documentId,
      receivable.tenantId,
      receivable.environment,
    );
    // A note cancelled after the charge: nothing to remind.
    if (!doc || doc.status === 'cancelled' || doc.status === 'cancelling')
      return false;
    if (
      !(await this.repo.claimReminder(
        receivable.id,
        receivable.tenantId,
        stage,
      ))
    )
      return false;
    const pixValid =
      receivable.pix &&
      (!receivable.pix.expiresAt || receivable.pix.expiresAt > now);
    try {
      await this.email.enqueueNotice(
        receivable.customerEmail!,
        receivableReminderEmail({
          stage: stage === 1 ? 'before' : stage === 2 ? 'due' : 'overdue',
          companyName: doc.companyName,
          customerName: receivable.customerName,
          documentLabel: `${DOCUMENT_LABEL[receivable.documentType]}${receivable.documentNumber ? ` ${receivable.documentNumber}` : ''}`,
          amount: formatBrl(receivable.amountCents / 100),
          dueDate: brDate(receivable.dueDate),
          pixCode: pixValid ? receivable.pix!.brCode : null,
          payUrl: pixValid
            ? receivable.pix!.paymentLink
            : (receivable.billet?.link ?? null),
          isTest: receivable.environment === 'test',
        }),
      );
      return true;
    } catch (error) {
      this.logger.warn({
        event: 'receivable_reminder_failed',
        tenantId: receivable.tenantId,
        receivableId: receivable.id,
        reason: error instanceof Error ? error.message : 'unknown',
      });
      return false;
    }
  }
}
