import type {
  CteDistributionAnswer,
  FreightEventData,
  FreightNoteData,
  FreightTakerRole,
} from '@/infra/external/cte/cte-distribution';
import type { Uf } from '@/modules/fiscal-core/domain/ports/authority.port';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

export interface FreightScope {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
}

/** A CT-e the company received, as listed (the XML stays in the table). */
export interface FreightNote {
  id: string;
  accessKey: string;
  number: string;
  series: string;
  issuerTaxId: string;
  issuerName: string;
  issuedAt: Date | null;
  /** Decimal text with a dot. */
  amount: string;
  takerRole: FreightTakerRole | null;
  /** True when the company itself pays the freight (its CNPJ is the taker's). */
  companyIsTaker: boolean;
  origin: string | null;
  destination: string | null;
  status: 'authorized' | 'cancelled';
  events: Array<{
    id: string;
    eventType: string;
    description: string;
    occurredAt: Date | null;
  }>;
}

export interface FreightSyncState {
  lastNsu: string;
  maxNsu: string;
  nextAllowedAt: Date | null;
  autoSync: boolean;
  lastSyncedAt: Date | null;
  lastResult:
    'documents' | 'empty' | 'throttled' | 'rejected' | 'unavailable' | null;
  lastMessage: string | null;
}

export interface FreightFilter {
  from?: Date;
  to?: Date;
  /** Only the CT-e the company pays (it is the taker). */
  takerOnly?: boolean;
  page: number;
  pageSize: number;
}

/** Stored XML of a CT-e or of one of its events. */
export interface FreightXml {
  name: string;
  xml: string;
}

export abstract class FreightNotesRepository {
  abstract list(
    scope: FreightScope,
    filter: FreightFilter,
  ): Promise<{ items: FreightNote[]; total: number }>;
  abstract upsertNote(
    scope: FreightScope,
    data: FreightNoteData,
    nsu: string,
    xml: string,
  ): Promise<void>;
  abstract saveEvent(
    scope: FreightScope,
    data: FreightEventData,
    nsu: string,
    xml: string,
  ): Promise<void>;
  abstract markCancelled(scope: FreightScope, accessKey: string): Promise<void>;
  abstract noteXml(scope: FreightScope, id: string): Promise<FreightXml | null>;
  abstract eventXml(
    scope: FreightScope,
    id: string,
  ): Promise<FreightXml | null>;
  abstract syncState(scope: FreightScope): Promise<FreightSyncState>;
  abstract saveSyncState(
    scope: FreightScope,
    patch: Partial<FreightSyncState>,
  ): Promise<FreightSyncState>;
  /** Companies of the tenant with the automatic search on whose wait is over. */
  abstract dueForAutoSync(tenantId: string, now: Date): Promise<FreightScope[]>;
}

/** The company as the Ambiente Nacional knows it: CNPJ and UF. */
export interface FreightCompany extends FreightScope {
  cnpj: string;
  uf: Uf;
}

/** The CT-e distribution, seen from the company. A missing or unusable certificate is thrown. */
export abstract class FreightNotesGateway {
  abstract distribute(
    company: FreightCompany,
    ultNsu: string,
  ): Promise<CteDistributionAnswer>;
}
