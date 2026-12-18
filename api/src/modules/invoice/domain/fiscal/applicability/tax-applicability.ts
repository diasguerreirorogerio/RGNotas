export type Obligation =
  | { readonly status: 'REQUIRED' }
  | { readonly status: 'NOT_APPLICABLE'; readonly reason: string }
  | { readonly status: 'UNSUPPORTED'; readonly reason: string }
  | {
      readonly status: 'MISSING_CONFIGURATION';
      readonly reason: string;
      readonly missingFields: readonly string[];
    };

export interface TaxApplicability {
  readonly strategy: string;
  readonly customerRequired: boolean;
  readonly iss: Obligation;
  readonly issWithheld: Obligation;
  readonly federalWithholding: Obligation;
  readonly cbs: Obligation;
  readonly ibs: Obligation;
  readonly specialTreatment: Obligation;
  readonly collectionWaived: boolean;
  /**
   * MEI or Simples that opted to declare IBS/CBS (`ibsCbsSimplesDeclaration`): the DPS
   * carries the IBSCBS group with the CST and cClassTrib of the service and no values,
   * while `cbs` and `ibs` stay NOT_APPLICABLE (nothing is calculated; they are paid in
   * the DAS). Absent means false.
   */
  readonly ibsCbsDeclaration?: boolean;
  readonly rulesVersion: string;
  readonly legalReferences: readonly string[];
}
