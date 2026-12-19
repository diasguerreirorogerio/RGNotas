import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

/** Where an event of the panel comes from. */
export type FiscalEventSource =
  /** Distributed by the SEFAZ for an NF-e issued to the company (purchase notes). */
  | 'received'
  /** The Ciência or the conclusive answer the company registered for a purchase note. */
  | 'answer'
  /** Cancellation or correction letter of an NF-e or NFC-e the company issued. */
  | 'issued_nfe'
  /** What the national portal reported for an NFS-e the company issued. */
  | 'issued_nfse'
  /** What the national portal distributed for an NFS-e another provider issued to the company. */
  | 'received_nfse'
  /** Distributed by the Ambiente Nacional for a CT-e in which the company appears (freight). */
  | 'received_cte';

export type FiscalEventDirection = 'received' | 'issued';
export type FiscalEventModel = 'nfe' | 'nfce' | 'nfse' | 'cte';
export type FiscalEventStatus = 'registered' | 'pending' | 'rejected';

export const FISCAL_EVENT_DIRECTIONS: readonly FiscalEventDirection[] = [
  'received',
  'issued',
];
export const FISCAL_EVENT_MODELS: readonly FiscalEventModel[] = [
  'nfe',
  'nfce',
  'nfse',
  'cte',
];
export const FISCAL_EVENT_STATUSES: readonly FiscalEventStatus[] = [
  'registered',
  'pending',
  'rejected',
];

/** One line of the panel: an event of a note, issued or received by the company. */
export interface FiscalEvent {
  /** Unique in the panel: the source and the id of the row it came from. */
  id: string;
  source: FiscalEventSource;
  direction: FiscalEventDirection;
  model: FiscalEventModel;
  occurredAt: Date | null;
  /** `tpEvento` for NF-e and NFC-e (110111, 210200...), the portal's name for NFS-e. */
  eventType: string;
  description: string;
  status: FiscalEventStatus;
  /** The purchase note, NF-e document or NFS-e the event belongs to, when RGNotas has it. */
  documentId: string | null;
  documentNumber: string | null;
  accessKey: string | null;
  /** Supplier of a received note, customer of an issued one. */
  counterpartName: string | null;
  counterpartTaxId: string | null;
  /** Text of a correction letter, reason of a cancellation or of a rejection. */
  detail: string | null;
  /** A received event has its XML kept (purchase notes route). */
  eventXmlId: string | null;
}

export interface FiscalEventScope {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
  /** Which documents the person may see. */
  sees: { nfe: boolean; nfse: boolean };
}

export interface FiscalEventFilter {
  from?: Date;
  to?: Date;
  direction?: FiscalEventDirection;
  model?: FiscalEventModel;
  eventTypes?: string[];
  status?: FiscalEventStatus;
  /** Part of the name or the CNPJ/CPF of the other party, or an access key. */
  search?: string;
  /** Only what asks for something: rejected events and cancellations of received notes. */
  actionable?: boolean;
  page: number;
  pageSize: number;
}

/** The counters at the top of the panel. */
export interface FiscalEventSummary {
  /** Authorized purchase notes without a conclusive answer, still within the 90 days. */
  unanswered: number;
  /** Of those, the ones whose 90 days end in the next 15. */
  deadlineSoon: number;
  /** Cancellations of received notes in the last 7 days. */
  receivedCancellations: number;
  /** Events of the company's own notes the authority rejected in the last 30 days. */
  rejectedIssued: number;
}

/** What the daily summary tells, for one company, about the last day. */
export interface FiscalEventDigest {
  /** Purchase notes the supplier cancelled in the period (number and supplier). */
  cancelledPurchases: Array<{ number: string | null; supplier: string | null }>;
  /** Correction letters of purchase notes in the period. */
  correctedPurchases: number;
  /** Purchase notes whose 90 days to answer end in the next 15. */
  deadlineSoon: number;
  /** Events of the company's own notes the authority rejected in the period. */
  rejectedIssued: number;
  /** The automatic search of purchase notes stopped on a refusal or a block of the SEFAZ. */
  searchStopped: boolean;
}

/** Where one reading (NF-e or CT-e distribution) stands. */
export interface ReadingHealth {
  autoSync: boolean;
  lastSyncedAt: Date | null;
  lastResult: string | null;
  lastMessage: string | null;
  /** The SEFAZ asked to wait until then. */
  nextAllowedAt: Date | null;
  lastNsu: string;
  maxNsu: string;
}

/** Saúde da busca: how the readings of the company stand, and what could stop them. */
export interface FiscalEventsHealth {
  purchaseNotes:
    | (ReadingHealth & {
        /** NSUs inside the kept range with no document kept, newest first (at most 20). */
        missingNsus: string[];
        missingCount: number;
      })
    | null;
  freight: ReadingHealth | null;
  /** The reading of the national NFS-e portal. */
  portal: {
    lastRunAt: Date | null;
    nextRunAt: Date | null;
    failures: number;
    lastError: string | null;
  } | null;
}

/** Days the recipient has to answer a note (Ajuste SINIEF 14/2026, NT 2020.001 v1.60). */
export const ANSWER_DAYS = 90;
/** The counter of deadlines looks this many days ahead. */
export const DEADLINE_WINDOW_DAYS = 15;

export abstract class FiscalEventsRepository {
  abstract list(
    scope: FiscalEventScope,
    filter: FiscalEventFilter,
  ): Promise<{ items: FiscalEvent[]; total: number }>;
  abstract summary(
    scope: FiscalEventScope,
    now: Date,
  ): Promise<FiscalEventSummary>;
  /** What happened from `since` to `now`, for the daily summary. */
  abstract digest(
    scope: FiscalEventScope,
    since: Date,
    now: Date,
  ): Promise<FiscalEventDigest>;
  /** Saúde da busca, from the reading states; asks nothing outside. */
  abstract health(scope: FiscalEventScope): Promise<FiscalEventsHealth>;
  /** Whether the company gets the daily summary by e-mail. */
  abstract digestEnabled(scope: FiscalEventScope): Promise<boolean>;
  abstract setDigest(scope: FiscalEventScope, enabled: boolean): Promise<void>;
  /** Production companies of the tenant with the daily summary on. */
  abstract digestCompanies(tenantId: string): Promise<string[]>;
}
