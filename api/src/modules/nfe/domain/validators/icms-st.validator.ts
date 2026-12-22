import type { PreSendValidator } from '@/modules/fiscal-core/application/emission-pipeline';
import { chargesIcmsSt } from '../icms-st';
import type { NfeDraft } from '../nfe-draft';

/**
 * ICMS-ST charged by the issuer (CSOSN 201/202, CST 10): only on an NF-e, and only with the MVA, the
 * internal rate of the destination and the rate of the operation itself (item or company). The draft
 * works the ST out when they are all there; an item that charges ST without it lacks a rate.
 */
export const icmsStValidator: PreSendValidator<NfeDraft> = {
  name: 'icms-st',
  validate(draft) {
    return draft.items.flatMap((item, index) => {
      if (!chargesIcmsSt(item.tax)) return [];
      const field = `items[${index}].tax`;
      if (draft.model === 65)
        return [
          {
            field: item.tax.cst ? `${field}.cst` : `${field}.csosn`,
            code: 'ICMS_ST_NOT_IN_NFCE',
            message:
              'The NFC-e does not carry ICMS-ST charged by the issuer (CSOSN 201/202, CST 10): issue an NF-e',
          },
        ];
      if (item.icmsSt) return [];
      return [
        {
          field: `${field}.pMVAST`,
          code: 'ICMS_ST_RATES_REQUIRED',
          message:
            'CSOSN 201/202 and CST 10 need pMVAST, pICMSST and the ICMS rate of the operation (pICMS, of the item or the company settings)',
        },
      ];
    });
  },
};
