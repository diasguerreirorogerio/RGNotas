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
  | 'issued_nfse';

export type FiscalEventDirection = 'received' | 'issued';
export type FiscalEventModel = 'nfe' | 'nfce' | 'nfse';
export type FiscalEventStatus = 'registered' | 'pending' | 'rejected';

export const FISCAL_EVENT_DIRECTIONS: readonly FiscalEventDirection[] = [
  'received',
  'issued',
];
export const FISCAL_EVENT_MODELS: readonly FiscalEventModel[] = [
  'nfe',
  'nfce',
  'nfse',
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
}
