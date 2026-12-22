import { Decimal } from '@/shared/types/money';
import type { NfeDraftItem } from '../nfe-draft';
import { centsToString, toCents } from '../totals';

/**
 * Valor líquido of the NT 2026.008 (`vUnComLiq`, `vProdLiq` and `vProdLiqTot`): the price of the item
 * without the taxes that sit inside it. Optional in the layout (rule I11c-10, which makes it
 * mandatory, is "implementação futura"), so it goes only with `NFE_NET_VALUE=send`.
 *
 * - Simples Nacional and MEI (no tax destacado in the item): the net value is the price itself.
 * - Regime normal (CRT 3): the price less the ICMS (rate times what is left of the base after
 *   `pRedBC`) and less the PIS and COFINS charged by rate (`Aliq`). ICMS-ST, IPI and IBS/CBS are not
 *   inside `vProd` and are not taken out. [conferir com o contador antes de ligar]
 *
 * Rules kept here: `vProdLiq` = `vUnComLiq` x `qCom` rounded to the cent (I11c-20, rejeição 1279) and
 * `vProdLiqTot` = the sum of the items' `vProdLiq` (W01a-10 and W01a-20, rejeições 1282 e 1283).
 */
export interface ItemNetValue {
  /** `vUnComLiq`: 2 to 10 decimals, trailing zeros beyond 2 dropped (TDec_1110v). */
  vUnComLiq: string;
  /** `vProdLiq`: 2 places. */
  vProdLiq: string;
}

const HUNDRED = new Decimal(100);

/** Share of the price taken by the taxes inside it, as a fraction (0.18 for 18%). */
function embeddedTaxShare(item: NfeDraftItem): Decimal {
  const normal = item.calc?.normal;
  if (!normal) return new Decimal(0);
  let share = new Decimal(0);
  const { icms } = normal;
  if (icms.pICMS !== undefined && icms.vICMS !== undefined) {
    const kept = HUNDRED.minus(new Decimal(icms.pRedBC ?? 0)).div(HUNDRED);
    share = share.plus(new Decimal(icms.pICMS).div(HUNDRED).times(kept));
  }
  for (const tax of [normal.pis, normal.cofins])
    if (tax.group === 'Aliq' && tax.rate !== undefined)
      share = share.plus(new Decimal(tax.rate).div(HUNDRED));
  return share;
}

function priceText(value: Decimal): string {
  const [whole, fraction = ''] = value.toFixed(10).split('.');
  return `${whole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`;
}

export function itemNetValue(item: NfeDraftItem): ItemNetValue {
  const share = embeddedTaxShare(item);
  const unit = new Decimal(item.unitPrice)
    .times(new Decimal(1).minus(share))
    .toDecimalPlaces(10, Decimal.ROUND_HALF_EVEN);
  const total = unit
    .times(new Decimal(item.quantity))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return { vUnComLiq: priceText(unit), vProdLiq: total.toFixed(2) };
}

/** `vProdLiqTot`: the sum of the items' `vProdLiq`. */
export function netValueTotal(items: readonly NfeDraftItem[]): string {
  return centsToString(
    items.reduce((sum, item) => sum + toCents(itemNetValue(item).vProdLiq), 0),
  );
}
