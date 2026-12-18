import { randomUUID } from 'node:crypto';
import type {
  AwarenessAnswer,
  DistributionAnswer,
  NoteSummary,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import {
  PurchaseNotesRepository,
  type NoteScope,
  type PurchaseNote,
  type PurchaseNoteManifestation,
  type PurchaseNoteQuery,
  type PurchaseNoteSyncState,
} from '../domain/purchase-note';
import {
  PurchaseNotesGateway,
  type RecipientCompany,
} from '../domain/purchase-notes.gateway';

type Stored = PurchaseNote & { fullXml: string | null };

const key = (scope: NoteScope) => `${scope.companyId}:${scope.environment}`;

/** In-memory stand-in of the repository, for the service tests. */
export class MemoryPurchaseNotesRepository extends PurchaseNotesRepository {
  readonly notes: Stored[] = [];
  readonly states = new Map<
    string,
    PurchaseNoteSyncState & { tenantId: string }
  >();

  syncState(scope: NoteScope): Promise<PurchaseNoteSyncState> {
    return Promise.resolve(
      this.states.get(key(scope)) ?? {
        companyId: scope.companyId,
        environment: scope.environment,
        lastNsu: '000000000000000',
        maxNsu: '000000000000000',
        nextAllowedAt: null,
        autoSync: false,
        lastSyncedAt: null,
        lastResult: null,
        lastMessage: null,
      },
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async dueForAutoSync(tenantId: string, now: Date): Promise<NoteScope[]> {
    return [...this.states.values()]
      .filter(
        (s) =>
          s.tenantId === tenantId &&
          s.autoSync &&
          (!s.nextAllowedAt || s.nextAllowedAt <= now),
      )
      .map((s) => ({
        tenantId,
        companyId: s.companyId,
        environment: s.environment,
      }));
  }

  async saveSyncState(
    scope: NoteScope,
    patch: Partial<PurchaseNoteSyncState>,
  ): Promise<PurchaseNoteSyncState> {
    const current = await this.syncState(scope);
    const next = { ...current, ...patch, tenantId: scope.tenantId };
    this.states.set(key(scope), next);
    return next;
  }

  private match(scope: NoteScope) {
    return (note: Stored) =>
      note.tenantId === scope.tenantId &&
      note.companyId === scope.companyId &&
      note.environment === scope.environment;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async upsert(
    scope: NoteScope,
    summary: NoteSummary,
    nsu: string | null,
    fullXml: string | null,
  ): Promise<void> {
    const existing = this.notes.find(
      (note) => this.match(scope)(note) && note.accessKey === summary.accessKey,
    );
    if (existing) {
      existing.nsu = existing.nsu ?? nsu;
      if (existing.status !== 'cancelled') existing.status = summary.status;
      existing.fullXml = existing.fullXml ?? fullXml;
      existing.hasFullXml = existing.fullXml !== null;
      return;
    }
    this.notes.push({
      id: randomUUID(),
      ...scope,
      accessKey: summary.accessKey,
      nsu,
      issuerTaxId: summary.issuerTaxId,
      issuerName: summary.issuerName,
      issuedAt: new Date(summary.issuedAt),
      totalAmount: summary.totalAmount,
      status: summary.status,
      hasFullXml: fullXml !== null,
      fullXml,
      awarenessSentAt: null,
      manifestation: null,
      manifestationAt: null,
      manifestationReason: null,
      importedAt: null,
      stockAddedAt: null,
      createdAt: new Date(),
    });
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async markCancelled(scope: NoteScope, accessKey: string): Promise<void> {
    for (const note of this.notes)
      if (this.match(scope)(note) && note.accessKey === accessKey)
        note.status = 'cancelled';
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async list(query: PurchaseNoteQuery) {
    const items = this.notes.filter(this.match(query));
    return {
      items: items.slice(
        (query.page - 1) * query.pageSize,
        query.page * query.pageSize,
      ),
      total: items.length,
    };
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async find(scope: NoteScope, id: string): Promise<PurchaseNote | null> {
    return this.notes.find((n) => this.match(scope)(n) && n.id === id) ?? null;
  }

  async fullXml(scope: NoteScope, id: string): Promise<string | null> {
    return (await this.find(scope, id))
      ? (this.notes.find((n) => n.id === id)?.fullXml ?? null)
      : null;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async markAwareness(scope: NoteScope, id: string): Promise<void> {
    const note = this.notes.find((n) => this.match(scope)(n) && n.id === id);
    if (note) note.awarenessSentAt = note.awarenessSentAt ?? new Date();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async markManifestation(
    scope: NoteScope,
    id: string,
    answer: { kind: PurchaseNoteManifestation; reason: string | null },
  ): Promise<boolean> {
    const note = this.notes.find((n) => this.match(scope)(n) && n.id === id);
    if (!note || note.manifestation) return false;
    note.manifestation = answer.kind;
    note.manifestationAt = new Date();
    note.manifestationReason = answer.reason;
    return true;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async markImported(
    scope: NoteScope,
    id: string,
    stock: boolean,
  ): Promise<void> {
    const note = this.notes.find((n) => this.match(scope)(n) && n.id === id);
    if (!note) return;
    note.importedAt = new Date();
    if (stock) note.stockAddedAt = note.stockAddedAt ?? new Date();
  }
}

/** Scripted Ambiente Nacional: answers in order, and records what it was asked. */
export class ScriptedPurchaseNotesGateway extends PurchaseNotesGateway {
  readonly distributions: DistributionAnswer[] = [];
  readonly consultations: DistributionAnswer[] = [];
  awareness: AwarenessAnswer = {
    kind: 'registered',
    cStat: '135',
    protocol: '891260000000001',
  };
  readonly asked: string[] = [];

  // eslint-disable-next-line @typescript-eslint/require-await
  async distribute(_company: RecipientCompany, ultNsu: string) {
    this.asked.push(`distribute:${ultNsu}`);
    return this.distributions.shift() ?? { kind: 'unavailable' as const };
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async consultKey(_company: RecipientCompany, accessKey: string) {
    this.asked.push(`consult:${accessKey}`);
    return this.consultations.shift() ?? { kind: 'unavailable' as const };
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async sendAwareness(_company: RecipientCompany, accessKey: string) {
    this.asked.push(`awareness:${accessKey}`);
    return this.awareness;
  }

  manifestation: AwarenessAnswer = {
    kind: 'registered',
    cStat: '135',
    protocol: '891260000000002',
  };

  // eslint-disable-next-line @typescript-eslint/require-await
  async sendManifestation(
    _company: RecipientCompany,
    accessKey: string,
    kind: PurchaseNoteManifestation,
    reason: string | null,
  ) {
    this.asked.push(
      `manifestation:${kind}:${accessKey}${reason ? `:${reason}` : ''}`,
    );
    return this.manifestation;
  }
}
