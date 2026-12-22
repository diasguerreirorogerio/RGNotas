import { Decimal } from '@/shared/types/money';
import { centsToString, toCents } from './totals';

/**
 * DIFAL (EC 87/2015, LC 190/2022) of an interstate sale to a final consumer who is not an ICMS
 * contributor (`idDest` 2, `indFinal` 1, `indIEDest` 9), regime normal (CRT 3): the group
 * `ICMSUFDest` with the difference between the internal rate of the destination and the interstate
 * rate, all of it to the destination since 2019 (`pICMSInterPart` 100), and the FCP of the
 * destination when it has one.
 *
 * - `single` base (base única): vBCUFDest = value of the operation;
 *   vICMSUFDest = vBCUFDest x pICMSUFDest - value x pICMSInter.
 * - `double` base (base dupla, the states that adopted it): the interstate ICMS is taken out and the
 *   internal one put in, vBCUFDest = (value - value x pICMSInter) / (1 - (pICMSUFDest + pFCPUFDest));
 *   vICMSUFDest = vBCUFDest x pICMSUFDest - value x pICMSInter.
 *
 * vFCPUFDest = vBCUFDest x pFCPUFDest. Neither goes into `vNF`. Which base the destination uses and
 * its rates are informed by the customer [conferir com o contador].
 */
export const INTERSTATE_RATES = ['4.00', '7.00', '12.00'] as const;
export type DifalBase = 'single' | 'double';

export interface Difal {
  vBCUFDest: string;
  vBCFCPUFDest?: string;
  pFCPUFDest?: string;
  pICMSUFDest: string;
  pICMSInter: (typeof INTERSTATE_RATES)[number];
  pICMSInterPart: '100.0000';
  vFCPUFDest?: string;
  vICMSUFDest: string;
  vICMSUFRemet: '0.00';
}

/** The interstate rate as the layout wants it (4.00, 7.00 or 12.00), or null when it is none of them. */
export function interstateRate(
  pICMS: string | number,
): (typeof INTERSTATE_RATES)[number] | null {
  const text = new Decimal(pICMS).toFixed(2);
  return (INTERSTATE_RATES as readonly string[]).includes(text)
    ? (text as (typeof INTERSTATE_RATES)[number])
    : null;
}

const percentOf = (cents: number, rate: Decimal.Value): number =>
  toCents(new Decimal(cents).dividedBy(100).times(rate).dividedBy(100));

export function computeDifal(
  baseCents: number,
  rates: {
    pICMSInter: (typeof INTERSTATE_RATES)[number];
    pICMSUFDest: string | number;
    pFCPUFDest?: string | number;
    base?: DifalBase;
  },
): Difal {
  const inter = new Decimal(rates.pICMSInter);
  const intra = new Decimal(rates.pICMSUFDest);
  const fcp =
    rates.pFCPUFDest === undefined ? null : new Decimal(rates.pFCPUFDest);
  const interCents = percentOf(baseCents, inter);
  const destBase =
    rates.base === 'double'
      ? toCents(
          new Decimal(baseCents - interCents)
            .dividedBy(100)
            .dividedBy(
              new Decimal(1).minus(intra.plus(fcp ?? 0).dividedBy(100)),
            ),
        )
      : baseCents;
  const difal = Math.max(0, percentOf(destBase, intra) - interCents);
  return {
    vBCUFDest: centsToString(destBase),
    ...(fcp && {
      vBCFCPUFDest: centsToString(destBase),
      pFCPUFDest: fcp.toFixed(4),
    }),
    pICMSUFDest: intra.toFixed(4),
    pICMSInter: rates.pICMSInter,
    pICMSInterPart: '100.0000',
    ...(fcp && { vFCPUFDest: centsToString(percentOf(destBase, fcp)) }),
    vICMSUFDest: centsToString(difal),
    vICMSUFRemet: '0.00',
  };
}
