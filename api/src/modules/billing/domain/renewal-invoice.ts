/**
 * Renewal invoices: what a subscriber gets by e-mail around each due date, and the receipt after a
 * payment. Pure rules here; the scheduler, the PDF and the e-mail use them.
 */

const DAY_MS = 86_400_000;
/** São Paulo has no daylight saving time since 2019: UTC-3 all year. */
const BRT_OFFSET_MS = 3 * 3_600_000;

/**
 * How the plan is paid. `card` (Stripe subscription) and `pix_auto` (Pix Automático) charge by
 * themselves; `pix_key` (static Pix on the admin's key) and `manual` (annual Pix or card, paid one
 * charge at a time) need the subscriber to pay.
 */
export type RenewalMethod = 'card' | 'pix_auto' | 'pix_key' | 'manual';

export const isAutomatic = (method: RenewalMethod) =>
  method === 'card' || method === 'pix_auto';

/** `before`: N days before; `due`: on the day; `overdue`: the day after; `final`: last day of grace. */
export type RenewalStage =
  | { kind: 'before'; days: number }
  | { kind: 'due' }
  | { kind: 'overdue'; graceLeft: number }
  | { kind: 'final' };

/** The São Paulo calendar day of an instant, as "YYYY-MM-DD". */
export function brtDay(at: Date): string {
  return new Date(at.getTime() - BRT_OFFSET_MS).toISOString().slice(0, 10);
}

function dayNumber(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
}

export function stageKey(stage: RenewalStage): string {
  return stage.kind === 'before' ? `before-${stage.days}` : stage.kind;
}

/**
 * Which notice is due today, if any. Each one has its own key, so a missed run sends it on the next
 * day and a second run on the same day sends nothing (the ledger records `${dueDay}:${key}`).
 *
 * - Before the due date: the smallest configured N that is at least the days left (so "7,1" sends
 *   one notice between 7 and 2 days before, and another the day before).
 * - Automatic charges (card, Pix Automático) get only the first notice: nothing to pay by hand.
 * - On the due date, the day after it and on the last day of the grace for the others.
 */
export function renewalStage(input: {
  dueDay: string;
  today: string;
  noticeDays: number[];
  graceDays: number;
  method: RenewalMethod;
}): RenewalStage | null {
  const left = dayNumber(input.dueDay) - dayNumber(input.today);
  const days = [...input.noticeDays].sort((a, b) => b - a);
  const automatic = isAutomatic(input.method);
  if (left > 0) {
    const fitting = days.filter((n) => n >= left);
    if (fitting.length === 0) return null;
    const n = fitting[fitting.length - 1];
    if (automatic && n !== days[0]) return null;
    return { kind: 'before', days: n };
  }
  if (automatic) return null;
  if (left === 0) return { kind: 'due' };
  const late = -left;
  if (late >= input.graceDays) return null;
  if (late === input.graceDays - 1 && late > 1) return { kind: 'final' };
  if (late === 1) return { kind: 'overdue', graceLeft: input.graceDays - 1 };
  return null;
}

export interface RenewalInvoice {
  /** "FAT-20261210-1A2B3C": the due day and the start of the workspace id. */
  number: string;
  /** Who charges: Admin → Cobrança display name (never a fixed brand). */
  issuerName: string;
  customerName: string;
  customerEmail: string;
  planName: string;
  cycle: 'monthly' | 'annual';
  periodStart: Date;
  periodEnd: Date;
  amountCents: number;
  dueDate: Date;
  method: RenewalMethod;
  /** Copia e cola of the static Pix, when there is one to pay. */
  pixCode: string | null;
  /** The billing page, where the subscriber pays or changes the method. */
  payUrl: string;
  graceDays: number;
  /** Set on a receipt. */
  paidAt: Date | null;
}

export function invoiceNumber(dueDay: string, tenantId: string): string {
  return `FAT-${dueDay.replace(/-/g, '')}-${tenantId.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

export function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function formatBrtDate(at: Date): string {
  return at.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

/** What the subscriber has to do, by method; the same lines go in the e-mail and in the PDF. */
export function paymentInstructions(invoice: RenewalInvoice): string[] {
  const due = formatBrtDate(invoice.dueDate);
  const grace =
    invoice.graceDays > 0
      ? `Depois do vencimento o plano continua ativo por ${invoice.graceDays} ${invoice.graceDays === 1 ? 'dia' : 'dias'}; sem pagamento, a conta volta ao plano gratuito.`
      : 'Sem pagamento até o vencimento, a conta volta ao plano gratuito.';
  if (invoice.paidAt)
    return ['Pagamento recebido. Nada mais a fazer: este é o seu recibo.'];
  switch (invoice.method) {
    case 'card':
      return [
        `A cobrança será feita automaticamente no cartão cadastrado em ${due}.`,
        'Para trocar o cartão ou cancelar, abra a página de cobrança.',
      ];
    case 'pix_auto':
      return [
        `A cobrança será feita automaticamente pelo Pix Automático autorizado no seu banco em ${due}.`,
        'Mantenha saldo na conta. Para cancelar, abra a página de cobrança ou o app do seu banco.',
      ];
    case 'pix_key':
      return [
        'Pague com o QR Code (no PDF anexo) ou com o Pix copia e cola, no app do seu banco.',
        'Pague exatamente o valor indicado: os centavos identificam o seu pagamento.',
        'A confirmação pode levar até 1 dia útil.',
        grace,
      ];
    default:
      return [
        `Abra a página de cobrança e pague a renovação com Pix ou cartão até ${due}.`,
        grace,
      ];
  }
}
