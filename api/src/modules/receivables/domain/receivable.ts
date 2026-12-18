import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

export type ReceivableDocumentType = 'nfse' | 'nfe' | 'nfce';
export type ReceivableStatus = 'open' | 'paid' | 'cancelled';
export type ReceivablePaidVia = 'pix' | 'boleto' | 'manual';

/** Prefix of the correlationID of the charges made for a note: the Woovi integration ignores them. */
export const NOTE_CHARGE_PREFIX = 'nfcob-';

/** What a note has to receive, with the Pix charge made for it (when there is one). */
export interface Receivable {
  id: string;
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
  documentType: ReceivableDocumentType;
  documentId: string;
  documentNumber: string | null;
  amountCents: number;
  /** YYYY-MM-DD. */
  dueDate: string;
  status: ReceivableStatus;
  paidAt: Date | null;
  paidVia: ReceivablePaidVia | null;
  customerName: string | null;
  customerEmail: string | null;
  pix: {
    correlationId: string;
    brCode: string;
    qrCodeImage: string | null;
    paymentLink: string | null;
    expiresAt: Date | null;
  } | null;
  /** Boleto com Pix at Efí (the Pix part, when Efí returns one, is in `pix`). */
  billet: ReceivableBillet | null;
  /** E-mail the customer a day before, on the due day and 3 days after. */
  remind: boolean;
  /** Last reminder sent: 0 none, 1 before, 2 due day, 3 overdue. */
  reminderStage: ReminderStage;
  lastReminderAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ReminderStage = 0 | 1 | 2 | 3;

export interface ReceivableBillet {
  /** Efí's charge id. */
  chargeId: number;
  /** Our id of the charge (`nfcob-<uuid>`), Efí's `custom_id`. */
  customId: string;
  /** Linha digitável. */
  barcode: string;
  /** Efí's page of the boleto, for the payer. */
  link: string | null;
  pdfUrl: string | null;
  /** SHA-256 of the token in the notification URL Efí calls for this charge. */
  notifyTokenHash: string | null;
}

/** Lists of the "Contas a receber" page. `overdue`: open and past the due date. */
export type ReceivableFilter =
  'open' | 'overdue' | 'paid' | 'cancelled' | 'all';

export interface ReceivableQuery {
  filter: ReceivableFilter;
  /** YYYY-MM-DD, Sao Paulo: what "overdue" is measured against. */
  today: string;
  companyId?: string;
  /** Customer name or note number. */
  search?: string;
  limit: number;
  offset: number;
}

export interface ReceivableSummary {
  open: { count: number; cents: number };
  overdue: { count: number; cents: number };
  /** Open and due in the next 7 days (today included). */
  dueSoon: { count: number; cents: number };
  /** Paid since the 1st of this month. */
  paidThisMonth: { count: number; cents: number };
}

export interface NewReceivable {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
  documentType: ReceivableDocumentType;
  documentId: string;
  documentNumber: string | null;
  amountCents: number;
  dueDate: string;
  customerName: string | null;
  customerEmail: string | null;
  pix: Receivable['pix'];
  billet?: ReceivableBillet | null;
  remind?: boolean;
}

/** The note a charge is for: only an authorized one can be charged. */
export interface BillableDocument {
  type: ReceivableDocumentType;
  id: string;
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
  companyName: string;
  status: string;
  number: string | null;
  /** What the note is worth, in cents (NFS-e: amount less the discount; NF-e/NFC-e: vNF). */
  totalCents: number;
  customer: { name: string | null; taxId: string | null; email: string | null };
}

export abstract class BillableDocumentReader {
  abstract find(
    id: string,
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<BillableDocument | null>;
}

/** Where the company receives the Pix of its notes. */
export type PixProvider = 'woovi' | 'efi';

export interface PixAccount {
  id: string;
  tenantId: string;
  environment: ExecutionEnvironment;
  provider: PixProvider;
  /** Woovi: the App ID. Efí: JSON with the client id, secret, .p12 (base64) and Pix key. */
  appIdEncrypted: string;
  webhookTokenHash: string;
  webhookReady: boolean;
  updatedAt: Date;
}

export abstract class ReceivablesRepository {
  abstract pixAccount(
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<PixAccount | null>;
  /** Webhook only (no tenant yet): the account by its id. */
  abstract pixAccountById(id: string): Promise<PixAccount | null>;
  abstract savePixAccount(input: {
    tenantId: string;
    environment: ExecutionEnvironment;
    provider: PixProvider;
    appIdEncrypted: string;
    webhookTokenHash: string;
    webhookReady: boolean;
  }): Promise<PixAccount>;
  abstract deletePixAccount(
    tenantId: string,
    environment: ExecutionEnvironment,
  ): Promise<void>;

  abstract openFor(
    tenantId: string,
    documentType: ReceivableDocumentType,
    documentId: string,
  ): Promise<Receivable | null>;
  /** The latest receivable of a note, whatever its status. */
  abstract latestFor(
    tenantId: string,
    documentType: ReceivableDocumentType,
    documentId: string,
  ): Promise<Receivable | null>;
  abstract create(input: NewReceivable): Promise<Receivable>;
  /** Webhook only: the receivable of a Pix charge, in any tenant. */
  abstract byCorrelationId(correlationId: string): Promise<Receivable | null>;
  /** Webhook only: the receivable of a boleto, by its `custom_id`, in any tenant. */
  abstract byBilletCustomId(customId: string): Promise<Receivable | null>;
  /** Open → paid; false when it was not open any more. */
  abstract markPaid(
    id: string,
    tenantId: string,
    paidAt: Date,
    via: ReceivablePaidVia,
  ): Promise<boolean>;
  /** Open → cancelled; false when it was not open any more. */
  abstract cancel(id: string, tenantId: string): Promise<boolean>;

  abstract byId(id: string, tenantId: string): Promise<Receivable | null>;
  abstract list(
    tenantId: string,
    environment: ExecutionEnvironment,
    query: ReceivableQuery,
  ): Promise<{ items: Receivable[]; total: number }>;
  abstract summary(
    tenantId: string,
    environment: ExecutionEnvironment,
    today: string,
  ): Promise<ReceivableSummary>;
  abstract setRemind(
    id: string,
    tenantId: string,
    remind: boolean,
  ): Promise<Receivable | null>;
  /** Open receivables with reminders on, due between `from` and `to` (YYYY-MM-DD). */
  abstract remindable(
    tenantId: string,
    from: string,
    to: string,
  ): Promise<Receivable[]>;
  /** Moves the reminder to `stage` if it is behind; false when another run already sent it. */
  abstract claimReminder(
    id: string,
    tenantId: string,
    stage: ReminderStage,
  ): Promise<boolean>;
}
