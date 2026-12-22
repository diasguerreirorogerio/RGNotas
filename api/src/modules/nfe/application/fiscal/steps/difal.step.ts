import { computeDifal, interstateRate } from '../../../domain/difal';
import {
  withCalc,
  withIssue,
  type ProductFiscalContext,
  type ProductFiscalStep,
} from '../../../domain/fiscal/product-fiscal';

/** CST whose operation carries ICMS: the others (40, 41, 50, 51, 60) have no DIFAL to pay. */
const TAXED_CSTS = new Set(['00', '10', '20', '90']);

/**
 * Regime normal (CRT 3), interstate sale to a final consumer who is not a contributor: the DIFAL of
 * each taxed item (see `domain/difal.ts`). The interstate rate is the ICMS rate of the item (4, 7 or
 * 12%); the internal rate of the destination (`pICMSUFDest`) comes in the item.
 */
export class DifalStep implements ProductFiscalStep {
  readonly name = 'difal';

  run(context: ProductFiscalContext): Promise<ProductFiscalContext> {
    return Promise.resolve(this.apply(context));
  }

  private apply(initial: ProductFiscalContext): ProductFiscalContext {
    if (!initial.difalRequired) return initial;
    let context = initial;
    for (const [index, item] of initial.items.entries()) {
      if (!TAXED_CSTS.has(item.cst ?? '00')) continue;
      const field = `items[${index}].tax`;
      const own =
        item.overrides.pICMS ?? initial.companyNormal?.pICMS ?? undefined;
      const pICMSInter = own === undefined ? null : interstateRate(own);
      if (!pICMSInter) {
        context = withIssue(context, {
          field: `${field}.pICMS`,
          code: 'DIFAL_INTER_RATE_INVALID',
          message:
            'An interstate sale to a final consumer needs the interstate ICMS rate on the item (pICMS 4, 7 or 12)',
        });
        continue;
      }
      const pICMSUFDest = item.overrides.pICMSUFDest;
      if (pICMSUFDest === undefined) {
        context = withIssue(context, {
          field: `${field}.pICMSUFDest`,
          code: 'DIFAL_RATE_REQUIRED',
          message:
            'An interstate sale to a final consumer who is not a contributor needs the internal ICMS rate of the destination (pICMSUFDest) for the DIFAL',
        });
        continue;
      }
      context = withCalc(context, index, {
        difal: computeDifal(item.baseCents, {
          pICMSInter,
          pICMSUFDest,
          ...(item.overrides.pFCPUFDest !== undefined && {
            pFCPUFDest: item.overrides.pFCPUFDest,
          }),
          base: item.overrides.difalBase ?? 'single',
        }),
      });
    }
    return context;
  }
}
