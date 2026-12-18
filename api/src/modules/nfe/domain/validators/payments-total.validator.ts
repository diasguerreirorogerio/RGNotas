import type { PreSendValidator } from '@/modules/fiscal-core/application/emission-pipeline';
import type { NfeDraft } from '../nfe-draft';

/**
 * Payments minus change must equal vNF, compared in whole cents. A devolução (finNFe 4) has no payment
 * (one `tPag` 90 of 0, checked by the purpose validator), so it is not compared.
 */
export const paymentsTotalValidator: PreSendValidator<NfeDraft> = {
  name: 'payments-total',
  validate(draft) {
    if (draft.finNfe === 4) return [];
    const paid = draft.payments.reduce((sum, p) => sum + p.cents, 0);
    return paid - draft.changeCents === draft.totals.vNF
      ? []
      : [
          {
            field: 'payments',
            code: 'PAYMENTS_TOTAL_MISMATCH',
            message:
              'The payments minus the change must equal the invoice total',
          },
        ];
  },
};
