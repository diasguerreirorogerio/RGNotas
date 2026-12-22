import { centsToString } from '../totals';
import type { BuildContext, XmlNode } from './context';

/**
 * `cobr`: the invoice (`fat`: `nFat`, `vOrig`, `vDesc`, `vLiq`) and one `dup` per installment
 * (`nDup`, `dVenc`, `vDup`). Only on an NF-e with installments; the NFC-e never has it.
 */
export function cobrGroup(ctx: BuildContext): XmlNode | undefined {
  const { billing, model } = ctx.draft;
  if (model !== 55 || !billing?.installments.length) return undefined;
  return {
    fat: {
      nFat: billing.invoiceNumber ?? String(ctx.number),
      vOrig: centsToString(billing.originalCents),
      vDesc: centsToString(billing.discountCents),
      vLiq: centsToString(billing.netCents),
    },
    dup: billing.installments.map((i) => ({
      nDup: i.number,
      dVenc: i.dueDate,
      vDup: centsToString(i.cents),
    })),
  };
}
