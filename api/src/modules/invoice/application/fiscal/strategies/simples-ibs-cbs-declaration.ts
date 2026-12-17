import type { FiscalError } from '@/modules/invoice/domain/fiscal/fiscal-error';
import { err, ok, type Result } from '@/modules/invoice/domain/fiscal/result';
import type { StrategyInput } from './tax-strategy';

/**
 * Whether a MEI declares the IBS/CBS classification in this DPS: only when the
 * company turned on `ibsCbsSimplesDeclaration` and the competence is on or after
 * the date the Simples rules take effect (`simples.ibscbs-effective`, 01/01/2027).
 * The Simples ME/EPP strategy applies the same test with the date it already reads.
 */
export function simplesIbsCbsDeclaration(
  input: StrategyInput,
): Result<boolean, FiscalError> {
  if (input.profile.ibsCbsSimplesDeclaration !== true) return ok(false);
  const date = input.invoice.competenceDate;
  const effective = input.policy.select('simples.ibscbs-effective', date);
  if (!effective.ok) return err(effective.error);
  return ok(date >= effective.value.parameters.effectiveFrom);
}
