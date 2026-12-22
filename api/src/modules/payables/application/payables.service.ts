import { Injectable, NotFoundException } from '@nestjs/common';
import {
  installmentsOf,
  PayablesRepository,
  type NewPayable,
  type Payable,
  type PayableQuery,
  type PayableScope,
} from '../domain/payable';

/** How many purchase notes with the full XML one import reads (the newest first). */
export const IMPORT_NOTES_LIMIT = 500;

function notFound(): NotFoundException {
  return new NotFoundException({
    code: 'PAYABLE_NOT_FOUND',
    message: 'Payable not found',
  });
}

export interface PayablesSummary {
  /** Open installments due before today: count and total (two places). */
  overdue: { count: number; total: string };
  /** Open installments due from today to 7 days ahead. */
  nextSevenDays: { count: number; total: string };
  /** Every open installment. */
  open: { count: number; total: string };
}

const sum = (items: Payable[]) => ({
  count: items.length,
  total: (
    items.reduce(
      (cents, item) => cents + Math.round(Number(item.amount) * 100),
      0,
    ) / 100
  ).toFixed(2),
});

/** `YYYY-MM-DD` of a date in São Paulo (where the due dates are civil dates). */
export function civilDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

const plusDays = (date: string, days: number): string => {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};

/**
 * Contas a pagar: the installments the company owes its suppliers. They come from the `cobr/dup` of
 * the purchase notes with the full XML (one row per installment, never twice) or are typed by hand.
 * Nothing here pays anyone: "Paguei" only records that it was paid.
 */
@Injectable()
export class PayablesService {
  constructor(private readonly payables: PayablesRepository) {}

  list(scope: PayableScope, query: PayableQuery): Promise<Payable[]> {
    return this.payables.list(scope, query);
  }

  async summary(
    scope: PayableScope,
    now = new Date(),
  ): Promise<PayablesSummary> {
    const open = await this.payables.list(scope, { status: 'open' });
    const today = civilDate(now);
    const limit = plusDays(today, 7);
    return {
      overdue: sum(open.filter((item) => item.dueDate < today)),
      nextSevenDays: sum(
        open.filter((item) => item.dueDate >= today && item.dueDate <= limit),
      ),
      open: sum(open),
    };
  }

  create(scope: PayableScope, input: NewPayable): Promise<Payable> {
    return this.payables.create(scope, input);
  }

  /** Reads the installments of the purchase notes with the full XML and adds the missing ones. */
  async importFromPurchaseNotes(
    scope: PayableScope,
  ): Promise<{ notesRead: number; created: number }> {
    const notes = await this.payables.notesWithXml(scope, IMPORT_NOTES_LIMIT);
    const inputs = notes.flatMap((note) =>
      installmentsOf(note.fullXml).map((installment): NewPayable => ({
        purchaseNoteId: note.id,
        installment: installment.number,
        supplierTaxId: note.issuerTaxId.slice(0, 14) || null,
        supplierName: note.issuerName.slice(0, 120) || 'Fornecedor',
        description: `NF-e ${note.accessKey.slice(25, 34).replace(/^0+/, '')}`,
        dueDate: installment.dueDate,
        amount: installment.amount,
      })),
    );
    const created = await this.payables.createMissing(scope, inputs);
    return { notesRead: notes.length, created };
  }

  async markPaid(scope: PayableScope, id: string, paidAt = new Date()) {
    const updated = await this.payables.setStatus(scope, id, 'paid', paidAt);
    if (!updated) throw notFound();
    return updated;
  }

  async reopen(scope: PayableScope, id: string) {
    const updated = await this.payables.setStatus(scope, id, 'open', null);
    if (!updated) throw notFound();
    return updated;
  }

  async cancel(scope: PayableScope, id: string) {
    const updated = await this.payables.setStatus(scope, id, 'cancelled', null);
    if (!updated) throw notFound();
    return updated;
  }
}
