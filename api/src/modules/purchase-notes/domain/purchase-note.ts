import type { NoteSummary } from '@/infra/external/nfe/sefaz/dfe-distribution';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

export type PurchaseNoteStatus = NoteSummary['status'];

/** A NF-e issued to the company's CNPJ, as the SEFAZ distributes it. */
export interface PurchaseNote {
  id: string;
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
  accessKey: string;
  nsu: string | null;
  issuerTaxId: string;
  issuerName: string;
  issuedAt: Date | null;
  /** Decimal text, two places. */
  totalAmount: string;
  status: PurchaseNoteStatus;
  /** The full `nfeProc` is here: it can go into the products. */
  hasFullXml: boolean;
  awarenessSentAt: Date | null;
  importedAt: Date | null;
  stockAddedAt: Date | null;
  createdAt: Date;
}

export type SyncResult =
  'documents' | 'empty' | 'throttled' | 'rejected' | 'unavailable';

/** Per company and environment: where the reading of the SEFAZ stopped and when it may go on. */
export interface PurchaseNoteSyncState {
  companyId: string;
  environment: ExecutionEnvironment;
  lastNsu: string;
  maxNsu: string;
  /** The SEFAZ asked for a one-hour wait (cStat 137 or 656) until this moment. */
  nextAllowedAt: Date | null;
  autoSync: boolean;
  lastSyncedAt: Date | null;
  lastResult: SyncResult | null;
  lastMessage: string | null;
}

export interface NoteScope {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
}

export interface PurchaseNoteQuery extends NoteScope {
  /** 1-based. */
  page: number;
  pageSize: number;
}

export abstract class PurchaseNotesRepository {
  /** The state, or the default one (NSU 0, automatic search off) when there is none yet. */
  abstract syncState(scope: NoteScope): Promise<PurchaseNoteSyncState>;
  /** Companies of the tenant with the automatic search on and the SEFAZ's wait over. */
  abstract dueForAutoSync(tenantId: string, now: Date): Promise<NoteScope[]>;
  abstract saveSyncState(
    scope: NoteScope,
    patch: Partial<Omit<PurchaseNoteSyncState, 'companyId' | 'environment'>>,
  ): Promise<PurchaseNoteSyncState>;
  /**
   * Inserts the summary, or updates it: the status may only get worse (a cancellation is never
   * undone) and the full XML, once there, stays.
   */
  abstract upsert(
    scope: NoteScope,
    summary: NoteSummary,
    nsu: string | null,
    fullXml: string | null,
  ): Promise<void>;
  abstract markCancelled(scope: NoteScope, accessKey: string): Promise<void>;
  abstract list(
    query: PurchaseNoteQuery,
  ): Promise<{ items: PurchaseNote[]; total: number }>;
  abstract find(scope: NoteScope, id: string): Promise<PurchaseNote | null>;
  abstract fullXml(scope: NoteScope, id: string): Promise<string | null>;
  abstract markAwareness(
    scope: NoteScope,
    id: string,
    protocol: string | null,
  ): Promise<void>;
  /** Records the import; `stock` when it added the quantities to the stock. */
  abstract markImported(
    scope: NoteScope,
    id: string,
    stock: boolean,
  ): Promise<void>;
}
