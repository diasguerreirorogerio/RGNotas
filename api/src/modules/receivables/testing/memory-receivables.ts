import { randomUUID } from 'node:crypto';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  BillableDocumentReader,
  ReceivablesRepository,
  type BillableDocument,
  type NewReceivable,
  type PixAccount,
  type Receivable,
  type ReceivableDocumentType,
  type ReceivablePaidVia,
  type ReceivableQuery,
  type ReceivableSummary,
  type ReminderStage,
} from '../domain/receivable';

/** In-memory repository for the unit tests. */
export class MemoryReceivablesRepository extends ReceivablesRepository {
  accounts: PixAccount[] = [];
  rows: Receivable[] = [];

  /** A copy, as a database read would return. */
  pixAccount(tenantId: string, environment: ExecutionEnvironment) {
    const found = this.accounts.find(
      (a) => a.tenantId === tenantId && a.environment === environment,
    );
    return Promise.resolve(found ? { ...found } : null);
  }
  pixAccountById(id: string) {
    const found = this.accounts.find((a) => a.id === id);
    return Promise.resolve(found ? { ...found } : null);
  }
  savePixAccount(input: Omit<PixAccount, 'id' | 'updatedAt'>) {
    const found = this.accounts.find(
      (a) =>
        a.tenantId === input.tenantId && a.environment === input.environment,
    );
    if (found) {
      Object.assign(found, input, { updatedAt: new Date() });
      return Promise.resolve({ ...found });
    }
    const account = { ...input, id: randomUUID(), updatedAt: new Date() };
    this.accounts.push(account);
    return Promise.resolve({ ...account });
  }
  deletePixAccount(tenantId: string, environment: ExecutionEnvironment) {
    this.accounts = this.accounts.filter(
      (a) => !(a.tenantId === tenantId && a.environment === environment),
    );
    return Promise.resolve();
  }
  openFor(tenantId: string, type: ReceivableDocumentType, id: string) {
    return Promise.resolve(
      this.rows.find(
        (r) =>
          r.tenantId === tenantId &&
          r.documentType === type &&
          r.documentId === id &&
          r.status === 'open',
      ) ?? null,
    );
  }
  latestFor(tenantId: string, type: ReceivableDocumentType, id: string) {
    const rows = this.rows.filter(
      (r) =>
        r.tenantId === tenantId &&
        r.documentType === type &&
        r.documentId === id,
    );
    return Promise.resolve(rows.at(-1) ?? null);
  }
  create(input: NewReceivable) {
    const row: Receivable = {
      ...input,
      billet: input.billet ?? null,
      id: randomUUID(),
      status: 'open',
      paidAt: null,
      paidVia: null,
      remind: input.remind ?? false,
      reminderStage: 0,
      lastReminderAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.rows.push(row);
    return Promise.resolve(row);
  }
  byBilletCustomId(customId: string) {
    return Promise.resolve(
      this.rows.find((r) => r.billet?.customId === customId) ?? null,
    );
  }
  byCorrelationId(correlationId: string) {
    return Promise.resolve(
      this.rows.find((r) => r.pix?.correlationId === correlationId) ?? null,
    );
  }
  markPaid(id: string, tenantId: string, paidAt: Date, via: ReceivablePaidVia) {
    const row = this.rows.find(
      (r) => r.id === id && r.tenantId === tenantId && r.status === 'open',
    );
    if (!row) return Promise.resolve(false);
    Object.assign(row, { status: 'paid', paidAt, paidVia: via });
    return Promise.resolve(true);
  }
  cancel(id: string, tenantId: string) {
    const row = this.rows.find(
      (r) => r.id === id && r.tenantId === tenantId && r.status === 'open',
    );
    if (!row) return Promise.resolve(false);
    row.status = 'cancelled';
    return Promise.resolve(true);
  }
  byId(id: string, tenantId: string) {
    return Promise.resolve(
      this.rows.find((r) => r.id === id && r.tenantId === tenantId) ?? null,
    );
  }
  private scoped(tenantId: string, environment: ExecutionEnvironment) {
    return this.rows.filter(
      (r) => r.tenantId === tenantId && r.environment === environment,
    );
  }
  list(
    tenantId: string,
    environment: ExecutionEnvironment,
    query: ReceivableQuery,
  ) {
    const term = query.search?.toLowerCase();
    const rows = this.scoped(tenantId, environment).filter(
      (r) =>
        (query.filter === 'all' ||
          (query.filter === 'overdue'
            ? r.status === 'open' && r.dueDate < query.today
            : r.status === query.filter)) &&
        (!query.companyId || r.companyId === query.companyId) &&
        (!term ||
          (r.customerName ?? '').toLowerCase().includes(term) ||
          (r.documentNumber ?? '').includes(term)),
    );
    return Promise.resolve({
      items: rows.slice(query.offset, query.offset + query.limit),
      total: rows.length,
    });
  }
  summary(tenantId: string, environment: ExecutionEnvironment, today: string) {
    const rows = this.scoped(tenantId, environment);
    const sum = (pick: (r: Receivable) => boolean) => {
      const hit = rows.filter(pick);
      return {
        count: hit.length,
        cents: hit.reduce((total, r) => total + r.amountCents, 0),
      };
    };
    const soon = new Date(`${today}T12:00:00Z`);
    soon.setUTCDate(soon.getUTCDate() + 7);
    const soonDay = soon.toISOString().slice(0, 10);
    const summary: ReceivableSummary = {
      open: sum((r) => r.status === 'open'),
      overdue: sum((r) => r.status === 'open' && r.dueDate < today),
      dueSoon: sum(
        (r) => r.status === 'open' && r.dueDate >= today && r.dueDate < soonDay,
      ),
      paidThisMonth: sum(
        (r) =>
          r.status === 'paid' &&
          !!r.paidAt &&
          r.paidAt.toISOString().slice(0, 7) === today.slice(0, 7),
      ),
    };
    return Promise.resolve(summary);
  }
  setRemind(id: string, tenantId: string, remind: boolean) {
    const row = this.rows.find((r) => r.id === id && r.tenantId === tenantId);
    if (!row) return Promise.resolve(null);
    row.remind = remind;
    return Promise.resolve({ ...row });
  }
  remindable(tenantId: string, from: string, to: string) {
    return Promise.resolve(
      this.rows.filter(
        (r) =>
          r.tenantId === tenantId &&
          r.status === 'open' &&
          r.remind &&
          !!r.customerEmail &&
          r.dueDate >= from &&
          r.dueDate <= to &&
          r.reminderStage < 3,
      ),
    );
  }
  claimReminder(id: string, tenantId: string, stage: ReminderStage) {
    const row = this.rows.find(
      (r) =>
        r.id === id &&
        r.tenantId === tenantId &&
        r.status === 'open' &&
        r.reminderStage < stage,
    );
    if (!row) return Promise.resolve(false);
    row.reminderStage = stage;
    row.lastReminderAt = new Date();
    return Promise.resolve(true);
  }
}

export class MemoryDocuments extends BillableDocumentReader {
  docs: BillableDocument[] = [];
  find(id: string, tenantId: string, environment: ExecutionEnvironment) {
    return Promise.resolve(
      this.docs.find(
        (d) =>
          d.id === id &&
          d.tenantId === tenantId &&
          d.environment === environment,
      ) ?? null,
    );
  }
}

/** A Woovi client double: records the calls, answers what each test sets. */
export function fakeWoovi() {
  const charges = new Map<string, { status: string; value: number }>();
  return {
    charges,
    listWebhooks: jest.fn().mockResolvedValue([]),
    createWebhook: jest.fn().mockResolvedValue(undefined),
    deleteWebhook: jest.fn().mockResolvedValue(undefined),
    createCharge: jest.fn(
      (input: { correlationID: string; valueCents: number }) => {
        charges.set(input.correlationID, {
          status: 'ACTIVE',
          value: input.valueCents,
        });
        return Promise.resolve({
          correlationID: input.correlationID,
          brCode: `000201${input.correlationID}`,
          qrCodeImage: 'https://qr.example/img.png',
          paymentLinkUrl: 'https://pay.example/c',
        });
      },
    ),
    getCharge: jest.fn((id: string) =>
      Promise.resolve(charges.get(id) ?? { status: 'ACTIVE', value: 0 }),
    ),
    deleteCharge: jest.fn().mockResolvedValue(undefined),
  };
}
