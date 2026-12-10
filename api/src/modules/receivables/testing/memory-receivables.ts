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
} from '../domain/receivable';

/** In-memory repository for the unit tests. */
export class MemoryReceivablesRepository extends ReceivablesRepository {
  accounts: PixAccount[] = [];
  rows: Receivable[] = [];

  pixAccount(tenantId: string, environment: ExecutionEnvironment) {
    return Promise.resolve(
      this.accounts.find(
        (a) => a.tenantId === tenantId && a.environment === environment,
      ) ?? null,
    );
  }
  pixAccountById(id: string) {
    return Promise.resolve(this.accounts.find((a) => a.id === id) ?? null);
  }
  async savePixAccount(input: Omit<PixAccount, 'id' | 'updatedAt'>) {
    const found = await this.pixAccount(input.tenantId, input.environment);
    if (found) {
      Object.assign(found, input, { updatedAt: new Date() });
      return { ...found };
    }
    const account = { ...input, id: randomUUID(), updatedAt: new Date() };
    this.accounts.push(account);
    return { ...account };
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
      id: randomUUID(),
      status: 'open',
      paidAt: null,
      paidVia: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.rows.push(row);
    return Promise.resolve(row);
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
