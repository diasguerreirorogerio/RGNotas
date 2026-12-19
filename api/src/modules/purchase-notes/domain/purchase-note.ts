import type {
  NoteSummary,
  ReceivedEvent,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

export type PurchaseNoteStatus = NoteSummary['status'];

/**
 * The conclusive answer of the recipient (manifestação do destinatário): the operation was
 * confirmed, is unknown to the company, or did not happen.
 */
export type PurchaseNoteManifestation = 'confirmed' | 'unknown' | 'not_done';

export const MANIFESTATIONS: readonly PurchaseNoteManifestation[] = [
  'confirmed',
  'unknown',
  'not_done',
];

/** The SEFAZ takes the reason of an "operação não realizada" with 15 to 255 characters. */
export const NOT_DONE_REASON_MIN = 15;
export const NOT_DONE_REASON_MAX = 255;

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
  manifestation: PurchaseNoteManifestation | null;
  manifestationAt: Date | null;
  /** Only for `not_done`. */
  manifestationReason: string | null;
  importedAt: Date | null;
  stockAddedAt: Date | null;
  /** In the queue of full XML requests since then; null when not queued. */
  xmlRequestedAt: Date | null;
  /** Why the last try of the queue did not bring the XML (it is tried again, then given up). */
  xmlRequestError: string | null;
  createdAt: Date;
}

/** An event the SEFAZ distributed for a note issued to the company (kept even before the note). */
export interface PurchaseNoteEvent {
  id: string;
  accessKey: string;
  nsu: string | null;
  eventType: string;
  sequence: number;
  occurredAt: Date | null;
  registeredAt: Date | null;
  authorTaxId: string | null;
  authorOrgan: string | null;
  description: string;
  detail: string | null;
  protocol: string | null;
  /** The full `procEventoNFe` is kept, not only the summary. */
  full: boolean;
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
  /** Every new note goes into the queue of full XML requests (registers its Ciência). */
  autoRequestXml: boolean;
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

/** Which notes go into a ZIP: the marked ones, or those issued in a period. */
export type PurchaseNoteSelection =
  { ids: string[] } | { from: Date; to: Date };

/** A note of the queue, with how many tries it already had. */
export interface QueuedNote {
  id: string;
  accessKey: string;
  attempts: number;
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
  /**
   * Keeps one event (by key, type and sequence): a full `procEventoNFe` replaces the summary of the
   * same event, never the other way round.
   */
  abstract saveEvent(
    scope: NoteScope,
    event: ReceivedEvent,
    nsu: string | null,
    xml: string,
  ): Promise<void>;
  /** The events of one note, oldest first. */
  abstract events(
    scope: NoteScope,
    accessKey: string,
  ): Promise<PurchaseNoteEvent[]>;
  /** The XML of one event, with what names its file. */
  abstract eventXml(
    scope: NoteScope,
    eventId: string,
  ): Promise<{
    accessKey: string;
    eventType: string;
    sequence: number;
    xml: string;
  } | null>;
  abstract list(
    query: PurchaseNoteQuery,
  ): Promise<{ items: PurchaseNote[]; total: number }>;
  abstract find(scope: NoteScope, id: string): Promise<PurchaseNote | null>;
  abstract fullXml(scope: NoteScope, id: string): Promise<string | null>;
  /** The notes of a selection, oldest first, up to `limit` (one more tells there are too many). */
  abstract select(
    scope: NoteScope,
    selection: PurchaseNoteSelection,
    limit: number,
  ): Promise<PurchaseNote[]>;
  abstract markAwareness(
    scope: NoteScope,
    id: string,
    protocol: string | null,
  ): Promise<void>;
  /**
   * Records the conclusive answer, once: false when the note already had one (or is not there).
   */
  abstract markManifestation(
    scope: NoteScope,
    id: string,
    answer: {
      kind: PurchaseNoteManifestation;
      reason: string | null;
      protocol: string | null;
    },
  ): Promise<boolean>;
  /**
   * Puts authorized notes without the full XML into the queue (by id, or by key for the automatic
   * option); returns the ids now in the queue.
   */
  abstract queueXmlRequests(
    scope: NoteScope,
    by: { ids: string[] } | { accessKeys: string[] },
  ): Promise<string[]>;
  /** Companies of the tenant with notes in the queue. */
  abstract scopesWithXmlQueue(tenantId: string): Promise<NoteScope[]>;
  /** The oldest notes of the queue of one company. */
  abstract nextQueued(scope: NoteScope, limit: number): Promise<QueuedNote[]>;
  /** One try of the queue that did not bring the XML: counted, and out of the queue when `giveUp`. */
  abstract markQueueAttempt(
    scope: NoteScope,
    id: string,
    error: string,
    giveUp: boolean,
  ): Promise<void>;
  /**
   * Takes one of the key queries (consChNFe) the SEFAZ allows per hour: false, with when the window
   * opens again, when they are used up.
   */
  abstract takeKeyQuery(
    scope: NoteScope,
    now: Date,
    perHour: number,
  ): Promise<{ allowed: boolean; retryAt: Date | null }>;
  /** Records the import; `stock` when it added the quantities to the stock. */
  abstract markImported(
    scope: NoteScope,
    id: string,
    stock: boolean,
  ): Promise<void>;
}
