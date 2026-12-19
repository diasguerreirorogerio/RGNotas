import { randomUUID } from 'node:crypto';
import type {
  AwarenessAnswer,
  DistributionAnswer,
  NoteSummary,
  ReceivedEvent,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import {
  PurchaseNotesRepository,
  type NoteScope,
  type PurchaseNote,
  type PurchaseNoteEvent,
  type PurchaseNoteManifestation,
  type PurchaseNoteQuery,
  type PurchaseNoteSelection,
  type PurchaseNoteSyncState,
  type QueuedNote,
} from '../domain/purchase-note';
import {
  PurchaseNotesGateway,
  type RecipientCompany,
} from '../domain/purchase-notes.gateway';

type Stored = PurchaseNote & {
  fullXml: string | null;
  xmlRequestAttempts: number;
};
type StoredEvent = PurchaseNoteEvent & NoteScope & { xml: string };

const dateOf = (value: string | undefined) => {
  const date = new Date(value ?? '');
  return Number.isNaN(date.getTime()) ? null : date;
};

const key = (scope: NoteScope) => `${scope.companyId}:${scope.environment}`;

/** In-memory stand-in of the repository, for the service tests. */
export class MemoryPurchaseNotesRepository extends PurchaseNotesRepository {
  readonly notes: Stored[] = [];
  readonly storedEvents: StoredEvent[] = [];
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
        autoRequestXml: false,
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
      if (fullXml !== null) {
        existing.xmlRequestedAt = null;
        existing.xmlRequestError = null;
      }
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
      xmlRequestedAt: null,
      xmlRequestError: null,
      xmlRequestAttempts: 0,
      createdAt: new Date(),
    });
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async markCancelled(scope: NoteScope, accessKey: string): Promise<void> {
    for (const note of this.notes)
      if (this.match(scope)(note) && note.accessKey === accessKey) {
        note.status = 'cancelled';
        note.xmlRequestedAt = null;
      }
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async saveEvent(
    scope: NoteScope,
    event: ReceivedEvent,
    nsu: string | null,
    xml: string,
  ): Promise<void> {
    const existing = this.storedEvents.find(
      (e) =>
        e.tenantId === scope.tenantId &&
        e.companyId === scope.companyId &&
        e.environment === scope.environment &&
        e.accessKey === event.accessKey &&
        e.eventType === event.eventType &&
        e.sequence === event.sequence,
    );
    if (existing) {
      existing.nsu = existing.nsu ?? nsu;
      if (event.full || !existing.full) {
        existing.xml = xml;
        existing.description = event.description;
        existing.detail = event.detail ?? existing.detail;
        existing.protocol = event.protocol ?? existing.protocol;
      } else {
        existing.detail = existing.detail ?? event.detail ?? null;
        existing.protocol = existing.protocol ?? event.protocol ?? null;
      }
      existing.full = existing.full || event.full;
      return;
    }
    this.storedEvents.push({
      id: randomUUID(),
      ...scope,
      accessKey: event.accessKey,
      nsu,
      eventType: event.eventType,
      sequence: event.sequence,
      occurredAt: dateOf(event.occurredAt),
      registeredAt: dateOf(event.registeredAt),
      authorTaxId: event.authorTaxId ?? null,
      authorOrgan: event.authorOrgan ?? null,
      description: event.description,
      detail: event.detail ?? null,
      protocol: event.protocol ?? null,
      full: event.full,
      xml,
      createdAt: new Date(),
    });
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async events(
    scope: NoteScope,
    accessKey: string,
  ): Promise<PurchaseNoteEvent[]> {
    return this.storedEvents
      .filter(
        (e) =>
          e.tenantId === scope.tenantId &&
          e.companyId === scope.companyId &&
          e.environment === scope.environment &&
          e.accessKey === accessKey,
      )
      .map(
        ({
          xml: _xml,
          tenantId: _t,
          companyId: _c,
          environment: _e,
          ...event
        }) => event,
      );
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async eventXml(scope: NoteScope, eventId: string) {
    const event = this.storedEvents.find(
      (e) =>
        e.tenantId === scope.tenantId &&
        e.companyId === scope.companyId &&
        e.environment === scope.environment &&
        e.id === eventId,
    );
    return event
      ? {
          accessKey: event.accessKey,
          eventType: event.eventType,
          sequence: event.sequence,
          xml: event.xml,
        }
      : null;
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
  async select(
    scope: NoteScope,
    selection: PurchaseNoteSelection,
    limit: number,
  ): Promise<PurchaseNote[]> {
    const inSelection = (note: Stored) =>
      'ids' in selection
        ? selection.ids.includes(note.id)
        : note.issuedAt !== null &&
          note.issuedAt >= selection.from &&
          note.issuedAt < selection.to;
    return this.notes
      .filter((note) => this.match(scope)(note) && inSelection(note))
      .sort(
        (a, b) => (a.issuedAt?.getTime() ?? 0) - (b.issuedAt?.getTime() ?? 0),
      )
      .slice(0, limit);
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

  readonly keyWindows = new Map<string, { started: Date; used: number }>();

  // eslint-disable-next-line @typescript-eslint/require-await
  async queueXmlRequests(
    scope: NoteScope,
    by: { ids: string[] } | { accessKeys: string[] },
  ): Promise<string[]> {
    const queued: string[] = [];
    for (const note of this.notes) {
      const chosen =
        'ids' in by
          ? by.ids.includes(note.id)
          : by.accessKeys.includes(note.accessKey);
      if (!this.match(scope)(note) || !chosen) continue;
      if (note.status !== 'authorized' || note.fullXml !== null) continue;
      if (!note.xmlRequestedAt) note.xmlRequestAttempts = 0;
      note.xmlRequestedAt = note.xmlRequestedAt ?? new Date();
      note.xmlRequestError = null;
      queued.push(note.id);
    }
    return queued;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async scopesWithXmlQueue(tenantId: string): Promise<NoteScope[]> {
    const seen = new Map<string, NoteScope>();
    for (const note of this.notes)
      if (note.tenantId === tenantId && note.xmlRequestedAt)
        seen.set(`${note.companyId}:${note.environment}`, {
          tenantId,
          companyId: note.companyId,
          environment: note.environment,
        });
    return [...seen.values()];
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async nextQueued(scope: NoteScope, limit: number): Promise<QueuedNote[]> {
    return this.notes
      .filter((note) => this.match(scope)(note) && note.xmlRequestedAt)
      .sort((a, b) => a.xmlRequestedAt!.getTime() - b.xmlRequestedAt!.getTime())
      .slice(0, limit)
      .map((note) => ({
        id: note.id,
        accessKey: note.accessKey,
        attempts: note.xmlRequestAttempts,
      }));
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async markQueueAttempt(
    scope: NoteScope,
    id: string,
    error: string,
    giveUp: boolean,
  ): Promise<void> {
    const note = this.notes.find((n) => this.match(scope)(n) && n.id === id);
    if (!note) return;
    note.xmlRequestAttempts++;
    note.xmlRequestError = error;
    if (giveUp) note.xmlRequestedAt = null;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async takeKeyQuery(scope: NoteScope, now: Date, perHour: number) {
    const window = this.keyWindows.get(key(scope));
    if (!window || window.started.getTime() <= now.getTime() - 3_600_000) {
      this.keyWindows.set(key(scope), { started: now, used: 1 });
      return { allowed: true, retryAt: null };
    }
    if (window.used < perHour) {
      window.used++;
      return { allowed: true, retryAt: null };
    }
    return {
      allowed: false,
      retryAt: new Date(window.started.getTime() + 3_600_000),
    };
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
  async consultNsu(_company: RecipientCompany, nsu: string) {
    this.asked.push(`nsu:${nsu}`);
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
