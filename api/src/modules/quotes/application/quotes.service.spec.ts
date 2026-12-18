import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  QuotesRepository,
  type LinkableInvoice,
  type Quote,
  type QuoteFields,
  type QuoteQuery,
  type QuoteScope,
  type QuoteStatus,
} from '../domain/quote';
import { QuotesService } from './quotes.service';

const scope: QuoteScope = { tenantId: 't1', environment: 'test' };
const company = 'c1';

const fields = (over: Partial<QuoteFields> = {}): QuoteFields => ({
  companyId: company,
  customer: {
    name: 'Maria',
    taxId: null,
    email: null,
    city: null,
    state: null,
  },
  service: {
    description: 'Consultoria',
    code: '010101',
    municipalityCode: null,
  },
  amountCents: 150000,
  notes: null,
  validUntil: '2026-12-20',
  ...over,
});

/** In memory, with the same status guards as the SQL. */
class FakeQuotes extends QuotesRepository {
  quotes = new Map<string, Quote>();
  invoices = new Map<string, LinkableInvoice>();
  companies = new Set([company, 'c2']);
  private seq = 0;

  companyBelongs(_scope: QuoteScope, id: string) {
    return Promise.resolve(this.companies.has(id));
  }

  create(s: QuoteScope, f: QuoteFields) {
    this.seq += 1;
    const quote: Quote = {
      id: `q${this.seq}`,
      tenantId: s.tenantId,
      environment: s.environment,
      number: this.seq,
      ...f,
      status: 'open',
      invoiceId: null,
      invoicedAt: null,
      createdAt: new Date('2026-12-17T12:00:00Z'),
      updatedAt: new Date('2026-12-17T12:00:00Z'),
    };
    this.quotes.set(quote.id, quote);
    return Promise.resolve(quote);
  }

  byId(_s: QuoteScope, id: string) {
    return Promise.resolve(this.quotes.get(id) ?? null);
  }

  list(_s: QuoteScope, query: QuoteQuery) {
    const all = [...this.quotes.values()].filter(
      (q) => !query.status || q.status === query.status,
    );
    return Promise.resolve({
      items: all.slice(query.offset, query.offset + query.limit),
      total: all.length,
    });
  }

  private patch(
    id: string,
    from: readonly QuoteStatus[],
    change: Partial<Quote>,
  ) {
    const quote = this.quotes.get(id);
    if (!quote || !from.includes(quote.status)) return Promise.resolve(null);
    const next = { ...quote, ...change };
    this.quotes.set(id, next);
    return Promise.resolve(next);
  }

  update(
    _s: QuoteScope,
    id: string,
    f: QuoteFields,
    from: readonly QuoteStatus[],
  ) {
    return this.patch(id, from, f);
  }

  setStatus(
    _s: QuoteScope,
    id: string,
    status: Exclude<QuoteStatus, 'invoiced'>,
    from: readonly QuoteStatus[],
  ) {
    return this.patch(id, from, { status });
  }

  markInvoiced(_s: QuoteScope, id: string, invoiceId: string, at: Date) {
    return this.patch(id, ['open', 'accepted', 'declined'], {
      status: 'invoiced',
      invoiceId,
      invoicedAt: at,
    });
  }

  delete(_s: QuoteScope, id: string, from: readonly QuoteStatus[]) {
    const quote = this.quotes.get(id);
    if (!quote || !from.includes(quote.status)) return Promise.resolve(false);
    this.quotes.delete(id);
    return Promise.resolve(true);
  }

  invoice(_s: QuoteScope, id: string) {
    return Promise.resolve(this.invoices.get(id) ?? null);
  }
}

describe('QuotesService', () => {
  let repo: FakeQuotes;
  let service: QuotesService;

  beforeEach(() => {
    repo = new FakeQuotes();
    service = new QuotesService(repo);
    service.now = () => new Date('2026-12-21T15:00:00Z');
  });

  it('creates a quote in reais and tells when it is past its date (São Paulo)', async () => {
    const view = await service.create(scope, fields());
    expect(view).toMatchObject({
      number: 1,
      amount: 1500,
      amountCents: 150000,
      status: 'open',
      expired: true,
      invoiceId: null,
    });
    service.now = () => new Date('2026-12-21T02:00:00Z'); // still the 20th in São Paulo
    expect((await service.get(scope, view.id)).expired).toBe(false);
  });

  it('refuses a company of another workspace', async () => {
    await expect(
      service.create(scope, fields({ companyId: 'other' })),
    ).rejects.toThrow(NotFoundException);
  });

  it('lists by status and clamps the page size', async () => {
    await service.create(scope, fields());
    const second = await service.create(scope, fields());
    await service.setStatus(scope, second.id, 'accepted');
    const accepted = await service.list(scope, {
      status: 'accepted',
      limit: 500,
    });
    expect(accepted.total).toBe(1);
    expect(accepted.items[0].id).toBe(second.id);
    expect((await service.list(scope, {})).total).toBe(2);
  });

  it('edits only an open quote', async () => {
    const quote = await service.create(scope, fields());
    await expect(
      service.update(scope, quote.id, fields({ amountCents: 99 })),
    ).resolves.toMatchObject({ amountCents: 99 });
    await service.setStatus(scope, quote.id, 'accepted');
    await expect(
      service.update(scope, quote.id, fields()),
    ).rejects.toMatchObject({
      response: { code: 'QUOTE_NOT_OPEN' },
    });
    await service.setStatus(scope, quote.id, 'open');
    await expect(
      service.update(scope, quote.id, fields({ amountCents: 100 })),
    ).resolves.toMatchObject({ amountCents: 100 });
    await expect(service.update(scope, 'missing', fields())).rejects.toThrow(
      NotFoundException,
    );
  });

  it('turns into the invoice once: same note again is fine, another note or a dead one is not', async () => {
    const quote = await service.create(scope, fields());
    repo.invoices.set('i1', { companyId: company, status: 'queued' });
    repo.invoices.set('i2', { companyId: company, status: 'authorized' });
    repo.invoices.set('dead', { companyId: company, status: 'rejected' });
    repo.invoices.set('elsewhere', { companyId: 'c2', status: 'queued' });

    await expect(
      service.linkInvoice(scope, quote.id, 'dead'),
    ).rejects.toMatchObject({ response: { code: 'QUOTE_INVOICE_NOT_ISSUED' } });
    await expect(
      service.linkInvoice(scope, quote.id, 'elsewhere'),
    ).rejects.toMatchObject({ response: { code: 'QUOTE_INVOICE_MISMATCH' } });
    await expect(
      service.linkInvoice(scope, quote.id, 'unknown'),
    ).rejects.toThrow(BadRequestException);

    const linked = await service.linkInvoice(scope, quote.id, 'i1');
    expect(linked).toMatchObject({
      status: 'invoiced',
      invoiceId: 'i1',
      expired: false,
      invoicedAt: '2026-12-21T15:00:00.000Z',
    });
    await expect(
      service.linkInvoice(scope, quote.id, 'i1'),
    ).resolves.toMatchObject({ invoiceId: 'i1' });
    await expect(service.linkInvoice(scope, quote.id, 'i2')).rejects.toThrow(
      ConflictException,
    );
  });

  it('keeps a billed quote: no status change, no edit, no delete', async () => {
    const quote = await service.create(scope, fields());
    repo.invoices.set('i1', { companyId: company, status: 'queued' });
    await service.linkInvoice(scope, quote.id, 'i1');
    for (const attempt of [
      service.setStatus(scope, quote.id, 'declined'),
      service.update(scope, quote.id, fields()),
      service.remove(scope, quote.id),
    ])
      await expect(attempt).rejects.toMatchObject({
        response: { code: 'QUOTE_ALREADY_INVOICED' },
      });
  });

  it('deletes a quote not yet billed, and says when there is none', async () => {
    const quote = await service.create(scope, fields());
    await service.setStatus(scope, quote.id, 'declined');
    await service.remove(scope, quote.id);
    await expect(service.get(scope, quote.id)).rejects.toMatchObject({
      response: { code: 'QUOTE_NOT_FOUND' },
    });
    await expect(service.remove(scope, quote.id)).rejects.toThrow(
      NotFoundException,
    );
  });
});
