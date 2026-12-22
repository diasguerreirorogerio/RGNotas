import { centsToString, toCents } from '../totals';
import { approximateTaxesTotals } from '../fiscal/approximate-taxes-text';
import type { BuildContext, XmlNode } from './context';
import { icmsStOfItem } from '../icms-st';
import {
  ibsCbsSimplesOf,
  itemTotalCents,
  simplesGIbsCbsRates,
  simplesTotalGroup,
} from './ibs-cbs-simples.group';
import { netValueTotal } from './net-value';

const ZERO = '0.00';

/** Sum of the 2-place money texts, as 2-place text (`0.00` when there is none). */
function sumOf(values: (string | undefined)[]): string {
  return centsToString(
    values.reduce(
      (sum, value) => sum + (value === undefined ? 0 : toCents(value)),
      0,
    ),
  );
}

/** DIFAL totals (W04c to W04g), only when an item carries `ICMSUFDest`. */
function difalTotals(
  ctx: BuildContext,
): Record<'vFCPUFDest' | 'vICMSUFDest' | 'vICMSUFRemet', string> | null {
  const difal = ctx.draft.items.flatMap((item) =>
    item.calc?.difal ? [item.calc.difal] : [],
  );
  if (difal.length === 0) return null;
  return {
    vFCPUFDest: sumOf(difal.map((d) => d.vFCPUFDest)),
    vICMSUFDest: sumOf(difal.map((d) => d.vICMSUFDest)),
    vICMSUFRemet: sumOf(difal.map((d) => d.vICMSUFRemet)),
  };
}

/** ICMS-ST charged by the issuer: the sums of the items' vBCST and vICMSST (zero when none charges it). */
function stTotals(ctx: BuildContext): Record<'vBCST' | 'vST', string> {
  const st = ctx.draft.items.flatMap((item) => {
    const found = icmsStOfItem(item);
    return found ? [found] : [];
  });
  return {
    vBCST: sumOf(st.map((s) => s.vBCST)),
    vST: sumOf(st.map((s) => s.vICMSST)),
  };
}

/** ICMS, PIS and COFINS totals: the sums of the items in the regime normal (CRT 3), zero in the Simples. */
function normalTotals(
  ctx: BuildContext,
): Record<'vBC' | 'vICMS' | 'vPIS' | 'vCOFINS', string> {
  const normal = ctx.draft.items.flatMap((item) =>
    item.calc?.normal ? [item.calc.normal] : [],
  );
  return {
    vBC: sumOf(normal.map((taxes) => taxes.icms.vBC)),
    vICMS: sumOf(normal.map((taxes) => taxes.icms.vICMS)),
    vPIS: sumOf(normal.map((taxes) => taxes.pis.value)),
    vCOFINS: sumOf(normal.map((taxes) => taxes.cofins.value)),
  };
}

/**
 * `total/ICMSTot`: the goods totals and, when the items have it, the approximate taxes (`vTotTrib`);
 * every other tax total is zero in the Simples; in the regime normal the ICMS, PIS and COFINS are the
 * sums of the items.
 */
export function totalGroup(ctx: BuildContext): XmlNode {
  const { totals } = ctx.draft;
  const simples = ibsCbsSimplesOf(ctx);
  const normal = normalTotals(ctx);
  const st = stTotals(ctx);
  const difal = difalTotals(ctx);
  return {
    // W01a (NT 2026.008): before ICMSTot, the sum of the items' vProdLiq.
    vProdLiqTot: ctx.netValue ? netValueTotal(ctx.draft.items) : undefined,
    ICMSTot: {
      vBC: normal.vBC,
      vICMS: normal.vICMS,
      vICMSDeson: ZERO,
      vFCPUFDest: difal?.vFCPUFDest,
      vICMSUFDest: difal?.vICMSUFDest,
      vICMSUFRemet: difal?.vICMSUFRemet,
      vFCP: ZERO,
      vBCST: st.vBCST,
      vST: st.vST,
      vFCPST: ZERO,
      vFCPSTRet: ZERO,
      vProd: centsToString(totals.vProd),
      vFrete: centsToString(totals.vFrete),
      vSeg: centsToString(totals.vSeg),
      vDesc: centsToString(totals.vDesc),
      vII: ZERO,
      vIPI: ZERO,
      vIPIDevol: ZERO,
      vPIS: normal.vPIS,
      vCOFINS: normal.vCOFINS,
      vOutro: centsToString(totals.vOutro),
      vNF: centsToString(totals.vNF),
      vTotTrib: approximateTaxesTotals(ctx.draft.items)?.vTotTrib,
    },
    IBSCBSTot: simples
      ? simplesTotalGroup(ctx.draft.items, simples, simplesGIbsCbsRates(ctx))
      : undefined,
    // W60: the sum of the items' vItem, required with IBSCBSTot (W60-05, W60-10).
    vNFTot: simples
      ? centsToString(
          ctx.draft.items.reduce((sum, item) => sum + itemTotalCents(item), 0),
        )
      : undefined,
  };
}
