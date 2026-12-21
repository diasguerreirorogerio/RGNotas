import type { PreSendValidator } from '@/modules/fiscal-core/application/emission-pipeline';
import { MAX_BATCHES_PER_ITEM } from '../item-batch';
import type { NfeDraft } from '../nfe-draft';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string): boolean =>
  DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/**
 * Lot and expiry (`rastro`): at most 500 per item, a lot number of 1 to 20 characters, a quantity
 * above zero, real dates and an expiry not before the manufacture.
 */
export const batchesValidator: PreSendValidator<NfeDraft> = {
  name: 'batches',
  validate(draft) {
    return draft.items.flatMap((item, index) => {
      const batches = item.batches ?? [];
      const field = `items[${index}].batches`;
      if (batches.length > MAX_BATCHES_PER_ITEM)
        return [
          {
            field,
            code: 'BATCHES_TOO_MANY',
            message: `An item takes at most ${MAX_BATCHES_PER_ITEM} lots`,
          },
        ];
      return batches.flatMap((batch, position) => {
        const at = `${field}[${position}]`;
        if (batch.number.length < 1 || batch.number.length > 20)
          return [
            {
              field: `${at}.number`,
              code: 'BATCH_INVALID',
              message: 'The lot number has 1 to 20 characters',
            },
          ];
        if (!(Number(batch.quantity) > 0))
          return [
            {
              field: `${at}.quantity`,
              code: 'BATCH_INVALID',
              message: 'The quantity of the lot must be above zero',
            },
          ];
        if (!isDate(batch.manufacturedOn) || !isDate(batch.expiresOn))
          return [
            {
              field: `${at}.expiresOn`,
              code: 'BATCH_INVALID',
              message: 'Send the manufacture and expiry dates as YYYY-MM-DD',
            },
          ];
        if (batch.expiresOn < batch.manufacturedOn)
          return [
            {
              field: `${at}.expiresOn`,
              code: 'BATCH_INVALID',
              message: 'The expiry date cannot be before the manufacture date',
            },
          ];
        if ((batch.aggregationCode ?? '').length > 20)
          return [
            {
              field: `${at}.aggregationCode`,
              code: 'BATCH_INVALID',
              message: 'The aggregation code has up to 20 characters',
            },
          ];
        return [];
      });
    });
  },
};
