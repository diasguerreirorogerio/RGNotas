import type { PreSendValidator } from '@/modules/fiscal-core/application/emission-pipeline';
import type { ValidationIssue } from '@/modules/fiscal-core/domain/ports/tax-validator.port';
import type { NfeDraft } from '@/modules/nfe/domain/nfe-draft';

/**
 * What the NFC-e does not do: other purposes than a normal sale, other UFs, the regime normal (CRT 3,
 * NF-e only for now). (Transport is refused by the DTO.)
 */
export const nfceScopeValidator: PreSendValidator<NfeDraft> = {
  name: 'nfce-scope',
  validate(draft) {
    const issues: ValidationIssue[] = [];
    if (draft.finNfe !== 1)
      issues.push({
        field: 'finNfe',
        code: 'NFCE_SCOPE_NOT_SUPPORTED',
        message: 'Only the normal NFC-e (finNfe 1) is supported',
      });
    if (draft.issuer.crt === 3)
      issues.push({
        field: 'company.crt',
        code: 'NFCE_SCOPE_NOT_SUPPORTED',
        message:
          'The NFC-e is only for the Simples Nacional (CRT 1) and the MEI (CRT 4) for now',
      });
    const state = draft.recipient?.address?.state;
    if (state && state !== draft.issuer.uf)
      issues.push({
        field: 'recipient.address.state',
        code: 'NFCE_SCOPE_NOT_SUPPORTED',
        message: 'The NFC-e is only for operations inside the issuer UF',
      });
    return issues;
  },
};
