import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { todayInSaoPaulo } from '@/modules/invoice-schedule/domain/recurrence';
import {
  DEAD_INVOICE_STATUSES,
  NOT_INVOICED,
  QuotesRepository,
  type Quote,
  type QuoteFields,
  type QuoteQuery,
  type QuoteScope,
  type QuoteStatus,
} from '../domain/quote';

export interface QuoteView {
  id: string;
  companyId: string;
  number: number;
  customer: Quote['customer'];
  service: Quote['service'];
  /** In reais, like an invoice's amount. */
  amount: number;
  amountCents: number;
  notes: string | null;
  validUntil: string | null;
  /** Not billed and past `validUntil` (São Paulo). The status is kept as it is. */
  expired: boolean;
  status: QuoteStatus;
  invoiceId: string | null;
  invoicedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteList {
  items: QuoteView[];
  total: number;
}

export function toQuoteView(quote: Quote, today: string): QuoteView {
  return {
    id: quote.id,
    companyId: quote.companyId,
    number: quote.number,
    customer: quote.customer,
    service: quote.service,
    amount: quote.amountCents / 100,
    amountCents: quote.amountCents,
    notes: quote.notes,
    validUntil: quote.validUntil,
    expired:
      quote.status !== 'invoiced' &&
      quote.validUntil !== null &&
      quote.validUntil < today,
    status: quote.status,
    invoiceId: quote.invoiceId,
    invoicedAt: quote.invoicedAt?.toISOString() ?? null,
    createdAt: quote.createdAt.toISOString(),
    updatedAt: quote.updatedAt.toISOString(),
  };
}

const notFound = () =>
  new NotFoundException({
    code: 'QUOTE_NOT_FOUND',
    message: 'Quote not found',
  });

/** Orçamentos: what a company proposes to a customer, until it becomes an NFS-e. */
@Injectable()
export class QuotesService {
  /** Replaced in tests to fix "today". */
  now: () => Date = () => new Date();

  constructor(private readonly repo: QuotesRepository) {}

  private view(quote: Quote): QuoteView {
    return toQuoteView(quote, todayInSaoPaulo(this.now()));
  }

  /** Read again to tell a missing quote from one in the wrong status. */
  private async refuse(
    scope: QuoteScope,
    id: string,
    message: string,
  ): Promise<never> {
    const quote = await this.repo.byId(scope, id);
    if (!quote) throw notFound();
    if (quote.status === 'invoiced')
      throw new ConflictException({
        code: 'QUOTE_ALREADY_INVOICED',
        message: 'The quote already became an invoice',
      });
    throw new ConflictException({ code: 'QUOTE_NOT_OPEN', message });
  }

  private async companyOf(scope: QuoteScope, companyId: string) {
    if (!(await this.repo.companyBelongs(scope, companyId)))
      throw new NotFoundException({
        code: 'COMPANY_NOT_FOUND',
        message: 'Company not found',
      });
  }

  async list(
    scope: QuoteScope,
    query: Partial<QuoteQuery>,
  ): Promise<QuoteList> {
    const result = await this.repo.list(scope, {
      status: query.status,
      companyId: query.companyId,
      limit: Math.min(Math.max(query.limit ?? 50, 1), 100),
      offset: Math.max(query.offset ?? 0, 0),
    });
    return {
      items: result.items.map((quote) => this.view(quote)),
      total: result.total,
    };
  }

  async get(scope: QuoteScope, id: string): Promise<QuoteView> {
    const quote = await this.repo.byId(scope, id);
    if (!quote) throw notFound();
    return this.view(quote);
  }

  async create(scope: QuoteScope, fields: QuoteFields): Promise<QuoteView> {
    await this.companyOf(scope, fields.companyId);
    return this.view(await this.repo.create(scope, fields));
  }

  /** Only an open quote is edited: an accepted one is reopened first. */
  async update(
    scope: QuoteScope,
    id: string,
    fields: QuoteFields,
  ): Promise<QuoteView> {
    await this.companyOf(scope, fields.companyId);
    const quote = await this.repo.update(scope, id, fields, ['open']);
    if (!quote)
      return this.refuse(scope, id, 'Only an open quote can be edited');
    return this.view(quote);
  }

  async setStatus(
    scope: QuoteScope,
    id: string,
    status: Exclude<QuoteStatus, 'invoiced'>,
  ): Promise<QuoteView> {
    const quote = await this.repo.setStatus(scope, id, status, NOT_INVOICED);
    if (!quote) return this.refuse(scope, id, 'The quote cannot change');
    return this.view(quote);
  }

  async remove(scope: QuoteScope, id: string): Promise<void> {
    if (!(await this.repo.delete(scope, id, NOT_INVOICED)))
      await this.refuse(scope, id, 'The quote cannot be deleted');
  }

  /**
   * The NFS-e issued from the quote. It must be of the same workspace, environment and company,
   * and still alive; linking the same note again is a no-op.
   */
  async linkInvoice(
    scope: QuoteScope,
    id: string,
    invoiceId: string,
  ): Promise<QuoteView> {
    const quote = await this.repo.byId(scope, id);
    if (!quote) throw notFound();
    if (quote.status === 'invoiced') {
      if (quote.invoiceId === invoiceId) return this.view(quote);
      throw new ConflictException({
        code: 'QUOTE_ALREADY_INVOICED',
        message: 'The quote already became another invoice',
      });
    }
    const invoice = await this.repo.invoice(scope, invoiceId);
    if (!invoice || invoice.companyId !== quote.companyId)
      throw new BadRequestException({
        code: 'QUOTE_INVOICE_MISMATCH',
        message: 'The invoice is not of the company of the quote',
      });
    if (DEAD_INVOICE_STATUSES.includes(invoice.status))
      throw new BadRequestException({
        code: 'QUOTE_INVOICE_NOT_ISSUED',
        message: 'The invoice was rejected or cancelled',
      });
    const linked = await this.repo.markInvoiced(
      scope,
      id,
      invoiceId,
      this.now(),
    );
    if (!linked) return this.linkInvoice(scope, id, invoiceId);
    return this.view(linked);
  }
}
