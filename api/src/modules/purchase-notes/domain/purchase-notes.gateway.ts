import type {
  AwarenessAnswer,
  DistributionAnswer,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import type { PurchaseNoteManifestation } from './purchase-note';
import type { Uf } from '@/modules/fiscal-core/domain/ports/authority.port';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

/** The company that receives the notes: whose certificate signs and whose CNPJ is asked about. */
export interface RecipientCompany {
  tenantId: string;
  companyId: string;
  environment: ExecutionEnvironment;
  /** CNPJ, digits only. */
  cnpj: string;
  uf: Uf;
}

/**
 * The Ambiente Nacional, seen from the recipient. A missing or unusable certificate is thrown (the
 * certificate module's errors), anything else the SEFAZ says comes back as an answer.
 */
export abstract class PurchaseNotesGateway {
  abstract distribute(
    company: RecipientCompany,
    ultNsu: string,
  ): Promise<DistributionAnswer>;
  abstract consultKey(
    company: RecipientCompany,
    accessKey: string,
  ): Promise<DistributionAnswer>;
  /** One document by its NSU (`consNSU`), counted in the same 20 per hour as the query by key. */
  abstract consultNsu(
    company: RecipientCompany,
    nsu: string,
  ): Promise<DistributionAnswer>;
  abstract sendAwareness(
    company: RecipientCompany,
    accessKey: string,
  ): Promise<AwarenessAnswer>;
  /** The conclusive answer (210200, 210220 or 210240 with its reason); same answers as the ciência. */
  abstract sendManifestation(
    company: RecipientCompany,
    accessKey: string,
    kind: PurchaseNoteManifestation,
    reason: string | null,
  ): Promise<AwarenessAnswer>;
}
