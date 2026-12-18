import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

/** aberto, aceito, recusado, faturado. */
export type QuoteStatus = 'open' | 'accepted' | 'declined' | 'invoiced';

export const QUOTE_STATUSES: readonly QuoteStatus[] = [
  'open',
  'accepted',
  'declined',
  'invoiced',
];

/** The customer as the new-invoice form takes it (a customer in Brazil). */
export interface QuoteCustomer {
  name: string;
  /** CPF or CNPJ, digits only. */
  taxId: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
}

export interface QuoteService {
  description: string;
  /** National service code (cTribNac), six digits. */
  code: string;
  /** IBGE code of the place of the service, when it is not the company's city. */
  municipalityCode: string | null;
}

export interface Quote {
  id: string;
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
  /** 1, 2, 3... per workspace and environment. */
  number: number;
  customer: QuoteCustomer;
  service: QuoteService;
  amountCents: number;
  notes: string | null;
  /** YYYY-MM-DD; null = no deadline. */
  validUntil: string | null;
  status: QuoteStatus;
  invoiceId: string | null;
  invoicedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface QuoteFields {
  companyId: string;
  customer: QuoteCustomer;
  service: QuoteService;
  amountCents: number;
  notes: string | null;
  validUntil: string | null;
}

export interface QuoteQuery {
  status?: QuoteStatus;
  companyId?: string;
  limit: number;
  offset: number;
}

export interface QuoteScope {
  tenantId: string;
  environment: ExecutionEnvironment;
}

/** The invoice a quote turned into, as far as the link needs it. */
export interface LinkableInvoice {
  companyId: string;
  status: string;
}

export abstract class QuotesRepository {
  /** The company is of the workspace and of the environment (companies are per environment). */
  abstract companyBelongs(
    scope: QuoteScope,
    companyId: string,
  ): Promise<boolean>;
  abstract create(scope: QuoteScope, fields: QuoteFields): Promise<Quote>;
  abstract byId(scope: QuoteScope, id: string): Promise<Quote | null>;
  abstract list(
    scope: QuoteScope,
    query: QuoteQuery,
  ): Promise<{ items: Quote[]; total: number }>;
  /** Only while the status is one of `from`; null when it was not. */
  abstract update(
    scope: QuoteScope,
    id: string,
    fields: QuoteFields,
    from: readonly QuoteStatus[],
  ): Promise<Quote | null>;
  abstract setStatus(
    scope: QuoteScope,
    id: string,
    status: Exclude<QuoteStatus, 'invoiced'>,
    from: readonly QuoteStatus[],
  ): Promise<Quote | null>;
  abstract markInvoiced(
    scope: QuoteScope,
    id: string,
    invoiceId: string,
    at: Date,
  ): Promise<Quote | null>;
  abstract delete(
    scope: QuoteScope,
    id: string,
    from: readonly QuoteStatus[],
  ): Promise<boolean>;
  abstract invoice(
    scope: QuoteScope,
    invoiceId: string,
  ): Promise<LinkableInvoice | null>;
}

/** Statuses a quote can be edited, accepted, declined or deleted from: anything not yet billed. */
export const NOT_INVOICED: readonly QuoteStatus[] = [
  'open',
  'accepted',
  'declined',
];

/** Notes that never existed at the SEFAZ/ADN: they do not bill a quote. */
export const DEAD_INVOICE_STATUSES = ['rejected', 'failed', 'cancelled'];
