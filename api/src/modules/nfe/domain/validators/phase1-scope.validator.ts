import type { PreSendValidator } from '@/modules/fiscal-core/application/emission-pipeline';
import type { ValidationIssue } from '@/modules/fiscal-core/domain/ports/tax-validator.port';
import type { NfeDraft } from '../nfe-draft';

/**
 * Phase 1 issues for Simples Nacional (CRT 1), MEI (CRT 4) and the regime normal (CRT 3, Lucro
 * Presumido or Real). The purpose (finNFe) is checked by the purpose validator of the NF-e and the
 * scope validator of the NFC-e.
 */
export const phase1ScopeValidator: PreSendValidator<NfeDraft> = {
  name: 'phase1-scope',
  validate(draft) {
    const issues: ValidationIssue[] = [];
    if (
      draft.issuer.crt !== 1 &&
      draft.issuer.crt !== 3 &&
      draft.issuer.crt !== 4
    )
      issues.push({
        field: 'company.crt',
        code: 'OUT_OF_PHASE1_SCOPE',
        message:
          'Only Simples Nacional (CRT 1), regime normal (CRT 3) and MEI (CRT 4) are supported',
      });
    return issues;
  },
};
