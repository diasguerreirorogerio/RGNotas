import type { PreSendValidator } from '@/modules/fiscal-core/application/emission-pipeline';
import type { ValidationIssue } from '@/modules/fiscal-core/domain/ports/tax-validator.port';
import { accessKeyDv } from '../access-key';
import type { NfeDraft } from '../nfe-draft';

/** 1 normal, 2 complementar, 4 devolução. 3 (ajuste) and the debit/credit notes are not issued. */
export const SUPPORTED_FIN_NFE = [1, 2, 4] as const;

/** The layout allows up to 999 `NFref`; a note that refers to more is not a devolução of a sale. */
export const MAX_REFERENCES = 99;

/** Same shape as the layout's `TChNFe`: the CNPJ part may have letters (alphanumeric CNPJ). */
const KEY_SHAPE = /^\d{6}[0-9A-Z]{12}\d{26}$/;

/**
 * The last three digits of the CFOPs that return goods (devolução), whatever the first digit: the
 * SEFAZ only accepts them on a devolução (finNFe 4), and a devolução only with them.
 */
const RETURN_CFOP_SUFFIXES = new Set([
  '201',
  '202',
  '203',
  '204',
  '205',
  '206',
  '207',
  '208',
  '209',
  '210',
  '211',
  '410',
  '411',
  '412',
  '413',
  '503',
  '504',
  '553',
  '555',
  '556',
  '660',
  '661',
  '662',
  '918',
  '919',
  '921',
]);

export const isReturnCfop = (cfop: string): boolean =>
  /^\d{4}$/.test(cfop) && RETURN_CFOP_SUFFIXES.has(cfop.slice(1));

/** A well-formed access key of an NF-e (55) or NFC-e (65) whose check digit matches. */
export function isValidReferenceKey(key: string): boolean {
  if (!KEY_SHAPE.test(key)) return false;
  const model = key.slice(20, 22);
  if (model !== '55' && model !== '65') return false;
  return accessKeyDv(key.slice(0, 43)) === Number(key[43]);
}

/**
 * NT 2026.002 (rules BA02-35 and VC02-40, production since 05/10/2026): a NF-e de saída may not refer
 * to a NFC-e (model 65); the SEFAZ answers 679. The complementar and the devolução are the exceptions.
 * A CF-e (model 59) or a NF-e with DANFE Simplificado Tipo 2 are refused too, but the first is never
 * a valid key here and the second cannot be told from the key.
 */
const refersToNfceOnSale = (fin: number, tpNf: number, key: string): boolean =>
  fin === 1 && tpNf !== 0 && key.slice(20, 22) === '65';

function referenceIssues(
  fin: number,
  tpNf: number,
  references: string[],
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if ((fin === 2 || fin === 4) && references.length === 0)
    issues.push({
      field: 'references',
      code: 'NFE_REFERENCE_REQUIRED',
      message:
        'A complementar or devolução NF-e refers to the access key of the original note',
    });
  if (references.length > MAX_REFERENCES)
    issues.push({
      field: 'references',
      code: 'NFE_REFERENCE_INVALID',
      message: `Up to ${MAX_REFERENCES} referenced notes`,
    });
  const seen = new Set<string>();
  references.forEach((key, index) => {
    if (!isValidReferenceKey(key) || seen.has(key))
      issues.push({
        field: `references[${index}]`,
        code: 'NFE_REFERENCE_INVALID',
        message: seen.has(key)
          ? 'This access key is already in the list'
          : 'Not a valid NF-e or NFC-e access key (44 characters, check digit)',
      });
    else if (refersToNfceOnSale(fin, tpNf, key))
      issues.push({
        field: `references[${index}]`,
        code: 'NFE_REFERENCE_NFCE_ON_SALE',
        message:
          'A sale NF-e may not refer to a NFC-e (NT 2026.002, rejection 679): only a complementar or devolução may',
      });
    seen.add(key);
  });
  return issues;
}

function cfopIssues(draft: NfeDraft): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const isReturn = draft.finNfe === 4;
  draft.items.forEach((item, index) => {
    const returning = isReturnCfop(item.cfop);
    if (isReturn && !returning)
      issues.push({
        field: `items[${index}].cfop`,
        code: 'NFE_RETURN_CFOP_REQUIRED',
        message:
          'A devolução uses a return CFOP (1202, 2202, 5202, 6202, 1411, 5411...)',
      });
    if (!isReturn && returning)
      issues.push({
        field: `items[${index}].cfop`,
        code: 'NFE_RETURN_CFOP_NOT_RETURN',
        message: 'A return CFOP is only used on a devolução NF-e (finNfe 4)',
      });
  });
  return issues;
}

const isNoPayment = (draft: NfeDraft): boolean =>
  draft.payments.length === 1 &&
  draft.payments[0].tPag === '90' &&
  draft.payments[0].cents === 0;

/**
 * The purpose of the NF-e (finNFe), its direction (tpNF) and the notes it refers to (NFref):
 * - only 1, 2 and 4 are issued;
 * - a complementar (2) and a devolução (4) refer to at least one valid key, never twice the same;
 * - a normal NF-e de saída never refers to a NFC-e (NT 2026.002);
 * - an entrada (tpNF 0) is only a devolução: goods a customer sends back;
 * - a devolução uses return CFOPs only, and a normal note none of them;
 * - a devolução has no payment: one `tPag` 90 (sem pagamento) of 0.
 */
export const purposeValidator: PreSendValidator<NfeDraft> = {
  name: 'purpose',
  validate(draft) {
    const fin = draft.finNfe;
    const issues: ValidationIssue[] = [];
    if (!(SUPPORTED_FIN_NFE as readonly number[]).includes(fin))
      issues.push({
        field: 'finNfe',
        code: 'OUT_OF_PHASE1_SCOPE',
        message:
          'Only the normal (1), complementar (2) and devolução (4) NF-e are supported',
      });
    issues.push(
      ...referenceIssues(fin, draft.tpNf ?? 1, draft.references ?? []),
    );
    if (draft.tpNf === 0 && fin !== 4)
      issues.push({
        field: 'tpNf',
        code: 'NFE_ENTRY_ONLY_RETURN',
        message:
          'An entrada NF-e (tpNf 0) is only issued as a devolução (finNfe 4)',
      });
    issues.push(...cfopIssues(draft));
    if (fin === 4 && !isNoPayment(draft))
      issues.push({
        field: 'payments',
        code: 'NFE_RETURN_PAYMENT',
        message:
          'A devolução has no payment: send one payment with tPag 90 (sem pagamento) and amount 0',
      });
    return issues;
  },
};
