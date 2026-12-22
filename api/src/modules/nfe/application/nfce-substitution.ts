import type { NfeDocumentSnapshot } from '../domain/nfe-document';

/**
 * Cancellation by substitution of a NFC-e (event 110112, NT 2018.004): the same sale went out twice,
 * once normally (`tpEmis` 1) and once off-line (`tpEmis` 9), and both were authorized. The normal one
 * is cancelled with the key of the off-line one, which stays. The SEFAZ accepts it up to 168 hours
 * after the authorization (past the short window of the ordinary cancellation) and only when the two
 * notes match: same total and same number of items.
 */
export const SUBSTITUTION_WINDOW_HOURS = 168;

/** Why a substitution is refused, as the `details[].code` of `NFCE_SUBSTITUTION_INVALID`. */
export type SubstitutionProblem =
  | 'NOT_NFCE'
  | 'NOT_NORMAL_EMISSION'
  | 'SUBSTITUTE_KEY_INVALID'
  | 'SUBSTITUTE_NOT_FOUND'
  | 'SUBSTITUTE_NOT_OFFLINE'
  | 'SUBSTITUTE_NOT_AUTHORIZED'
  | 'SUBSTITUTE_OTHER_COMPANY'
  | 'SUBSTITUTE_IS_SAME_NOTE'
  | 'TOTAL_DIFFERS'
  | 'ITEMS_DIFFER'
  | 'DEADLINE_PASSED';

const KEY_PATTERN = /^\d{44}$/;

/** `mod` (positions 21-22) and `tpEmis` (position 35) of a 44-digit access key. */
export const keyModel = (key: string): string => key.slice(20, 22);
export const keyTpEmis = (key: string): string => key.slice(34, 35);

/** What can be told from the keys alone, before the substitute is looked up. */
export function substitutionKeyProblem(
  current: Pick<NfeDocumentSnapshot, 'model' | 'accessKey'>,
  substituteKey: string,
): SubstitutionProblem | null {
  if (current.model !== 65) return 'NOT_NFCE';
  if (keyTpEmis(current.accessKey ?? '') !== '1') return 'NOT_NORMAL_EMISSION';
  if (!KEY_PATTERN.test(substituteKey) || keyModel(substituteKey) !== '65')
    return 'SUBSTITUTE_KEY_INVALID';
  if (substituteKey === current.accessKey) return 'SUBSTITUTE_IS_SAME_NOTE';
  if (keyTpEmis(substituteKey) !== '9') return 'SUBSTITUTE_NOT_OFFLINE';
  return null;
}

type Comparable = Pick<
  NfeDocumentSnapshot,
  'companyId' | 'status' | 'items' | 'totals' | 'authorizedAt'
>;

/** The checks that need the substitute note (found by its key in the same account). */
export function substitutionProblem(
  current: Comparable,
  substitute: Comparable | null,
  now: Date,
): SubstitutionProblem | null {
  if (!substitute) return 'SUBSTITUTE_NOT_FOUND';
  if (substitute.companyId !== current.companyId)
    return 'SUBSTITUTE_OTHER_COMPANY';
  if (substitute.status !== 'authorized') return 'SUBSTITUTE_NOT_AUTHORIZED';
  if (substitute.totals.vNF !== current.totals.vNF) return 'TOTAL_DIFFERS';
  if (substitute.items.length !== current.items.length) return 'ITEMS_DIFFER';
  const authorizedAt = current.authorizedAt;
  if (
    authorizedAt &&
    now.getTime() - authorizedAt.getTime() >
      SUBSTITUTION_WINDOW_HOURS * 3_600_000
  )
    return 'DEADLINE_PASSED';
  return null;
}
