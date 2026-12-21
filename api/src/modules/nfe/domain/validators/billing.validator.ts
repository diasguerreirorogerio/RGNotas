import type { PreSendValidator } from '@/modules/fiscal-core/application/emission-pipeline';
import type { ValidationIssue } from '@/modules/fiscal-core/domain/ports/tax-validator.port';
import { todayInEstablishmentTimezone } from '@/shared/dates/date-time';
import { MAX_INSTALLMENTS } from '../billing';
import type { NfeDraft } from '../nfe-draft';
import { isAcceptedText } from './text-charset.validator';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

/**
 * The installments of the NF-e (`cobr`): only on an NF-e, 1 to 120, each with a real due date that
 * is not before today (São Paulo) and a value above zero, and their sum never above the total of the
 * note. A due date before the issue date is refused by the SEFAZ [não verificado: rejeição da regra
 * de duplicata conferida só em fontes secundárias].
 */
export const billingValidator: PreSendValidator<NfeDraft> = {
  name: 'billing',
  validate(draft, _context, now: Date = new Date()) {
    const { billing } = draft;
    if (!billing) return [];
    const issues: ValidationIssue[] = [];
    if (draft.model !== 55) {
      issues.push({
        field: 'billing',
        code: 'NFCE_BILLING_NOT_ALLOWED',
        message: 'The NFC-e has no installments',
      });
      return issues;
    }
    if (billing.installments.length > MAX_INSTALLMENTS)
      issues.push({
        field: 'billing.installments',
        code: 'NFE_INSTALLMENTS_TOO_MANY',
        message: `Up to ${MAX_INSTALLMENTS} installments`,
      });
    const today = todayInEstablishmentTimezone(now);
    billing.installments.forEach((installment, index) => {
      const field = `billing.installments[${index}]`;
      if (!isRealDate(installment.dueDate))
        issues.push({
          field: `${field}.dueDate`,
          code: 'NFE_INSTALLMENT_DUE_DATE_INVALID',
          message: 'The due date must be a real date (YYYY-MM-DD)',
        });
      else if (installment.dueDate < today)
        issues.push({
          field: `${field}.dueDate`,
          code: 'NFE_INSTALLMENT_DUE_DATE_PAST',
          message: 'The due date cannot be before today',
        });
      if (installment.cents <= 0)
        issues.push({
          field: `${field}.amount`,
          code: 'NFE_INSTALLMENT_AMOUNT_INVALID',
          message: 'Each installment must be greater than zero',
        });
    });
    if (billing.netCents > draft.totals.vNF)
      issues.push({
        field: 'billing.installments',
        code: 'NFE_INSTALLMENTS_ABOVE_TOTAL',
        message: 'The installments add up to more than the total of the note',
      });
    if (
      billing.invoiceNumber &&
      (billing.invoiceNumber.length > 60 ||
        !isAcceptedText(billing.invoiceNumber))
    )
      issues.push({
        field: 'billing.invoiceNumber',
        code: 'NFE_INVOICE_NUMBER_INVALID',
        message:
          'The invoice number has up to 60 letters, digits or common punctuation',
      });
    return issues;
  },
};
