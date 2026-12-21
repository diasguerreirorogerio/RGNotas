import type { PreSendValidator } from '@/modules/fiscal-core/application/emission-pipeline';
import type { NfeDraft } from '../nfe-draft';

/**
 * Simples Nacional: 102 and 400 without credit, 101 with credit, 500 ICMS charged before by ST, 201
 * (with credit) and 202 (without) charging the ICMS-ST.
 */
const SUPPORTED = ['102', '101', '400', '500', '201', '202'];

export const csosnValidator: PreSendValidator<NfeDraft> = {
  name: 'csosn',
  validate(draft) {
    // The regime normal (CRT 3) has no CSOSN: its ICMS CST is checked by the fiscal engine.
    if (draft.issuer.crt === 3) return [];
    return draft.items.flatMap((item, index) =>
      SUPPORTED.includes(item.tax.csosn)
        ? []
        : [
            {
              field: `items[${index}].tax.csosn`,
              code: 'CSOSN_NOT_SUPPORTED',
              message:
                'Only CSOSN 102, 101, 400, 500, 201 and 202 are supported',
            },
          ],
    );
  },
};
