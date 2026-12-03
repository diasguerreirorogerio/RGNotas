import {
  brtDay,
  invoiceNumber,
  paymentInstructions,
  renewalStage,
  stageKey,
  type RenewalInvoice,
  type RenewalMethod,
} from './renewal-invoice';

const at = (today: string, method: RenewalMethod = 'pix_key') =>
  renewalStage({
    dueDay: '2026-12-20',
    today,
    noticeDays: [7, 1],
    graceDays: 7,
    method,
  });

describe('renewalStage', () => {
  it('sends one notice between 7 and 2 days before, one the day before', () => {
    expect(at('2026-12-12')).toBeNull();
    expect(at('2026-12-13')).toEqual({ kind: 'before', days: 7 });
    expect(at('2026-12-18')).toEqual({ kind: 'before', days: 7 });
    expect(at('2026-12-19')).toEqual({ kind: 'before', days: 1 });
  });

  it('on the due date, the day after and on the last day of the grace', () => {
    expect(at('2026-12-20')).toEqual({ kind: 'due' });
    expect(at('2026-12-21')).toEqual({ kind: 'overdue', graceLeft: 6 });
    expect(at('2026-12-22')).toBeNull();
    expect(at('2026-12-26')).toEqual({ kind: 'final' });
    expect(at('2026-12-27')).toBeNull();
  });

  it('automatic charges get only the first notice', () => {
    for (const method of ['card', 'pix_auto'] as const) {
      expect(at('2026-12-13', method)).toEqual({ kind: 'before', days: 7 });
      expect(at('2026-12-19', method)).toBeNull();
      expect(at('2026-12-20', method)).toBeNull();
      expect(at('2026-12-21', method)).toBeNull();
    }
  });

  it('without days before, only on the due date and after; no grace, nothing after', () => {
    const stage = (today: string, graceDays: number) =>
      renewalStage({
        dueDay: '2026-12-20',
        today,
        noticeDays: [],
        graceDays,
        method: 'manual',
      });
    expect(stage('2026-12-19', 7)).toBeNull();
    expect(stage('2026-12-20', 0)).toEqual({ kind: 'due' });
    expect(stage('2026-12-21', 0)).toBeNull();
    expect(stage('2026-12-21', 2)).toEqual({ kind: 'overdue', graceLeft: 1 });
  });

  it('gives each notice its own key', () => {
    expect(stageKey({ kind: 'before', days: 7 })).toBe('before-7');
    expect(stageKey({ kind: 'final' })).toBe('final');
  });
});

describe('renewal invoice helpers', () => {
  it('uses the São Paulo calendar day', () => {
    expect(brtDay(new Date('2026-12-20T02:00:00Z'))).toBe('2026-12-19');
    expect(brtDay(new Date('2026-12-20T03:00:00Z'))).toBe('2026-12-20');
  });

  it('numbers the invoice by due date and workspace', () => {
    expect(
      invoiceNumber('2026-12-20', 'ab12cd34-0000-4000-8000-000000000000'),
    ).toBe('FAT-20261220-AB12CD');
  });

  it('tells how to pay by method', () => {
    const invoice = {
      dueDate: new Date('2026-12-20T03:00:00Z'),
      graceDays: 7,
      paidAt: null,
    } as RenewalInvoice;
    expect(
      paymentInstructions({ ...invoice, method: 'pix_key' }).join(' '),
    ).toContain('exatamente o valor');
    expect(paymentInstructions({ ...invoice, method: 'card' })[0]).toContain(
      'automaticamente no cartão',
    );
    expect(
      paymentInstructions({ ...invoice, method: 'manual' }).join(' '),
    ).toContain('7 dias');
    expect(
      paymentInstructions({ ...invoice, method: 'manual', paidAt: new Date() }),
    ).toEqual(['Pagamento recebido. Nada mais a fazer: este é o seu recibo.']);
  });
});
