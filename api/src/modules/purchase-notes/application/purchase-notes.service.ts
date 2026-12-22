import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  padNsu,
  type DistributionAnswer,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import { isUf } from '@/infra/external/nfe/sefaz/uf';
import { CompanyService } from '@/modules/company/application/company.service';
import { NfeEmissionPreconditions } from '@/modules/fiscal-core/application/nfe-emission-preconditions';
import { CANCEL_EVENT } from '@/modules/nfe/domain/builder/env-evento.builder';
import {
  nfeCertificateProblem,
  nfeProductionDisabled,
} from '@/modules/nfe/application/nfe-errors';
import { certificateProblemOf } from '@/modules/nfe/application/nfe-event-context';
import {
  ProductImportService,
  type ProductImportResult,
} from '@/modules/service-favorites/application/product-import.service';
import {
  PurchaseNotesRepository,
  type NoteScope,
  NOT_DONE_REASON_MAX,
  NOT_DONE_REASON_MIN,
  type PurchaseNote,
  type PurchaseNoteEvent,
  type PurchaseNoteManifestation,
  type PurchaseNoteSyncState,
} from '../domain/purchase-note';
import {
  PurchaseNotesGateway,
  type RecipientCompany,
} from '../domain/purchase-notes.gateway';
import {
  purchaseReturnDraft,
  type PurchaseReturnDraft,
} from '../domain/purchase-return';
import { RecipientCertificateError } from '../domain/recipient-certificate.error';

/** The SEFAZ asks for one hour between queries once there is nothing new (137) or after a 656. */
export const SEFAZ_WAIT_MS = 60 * 60_000;
/** Lots of up to 50 documents: five lots per run keeps one run short, the next run goes on. */
export const MAX_ROUNDS = 5;
/** NT 2014.002: at most 20 queries by key (consChNFe) per hour; the click and the queue share them. */
export const KEY_QUERIES_PER_HOUR = 20;
/** Notes of the queue tried per company in one run of the worker. */
export const QUEUE_BATCH = 10;
/** Tries of one note before it leaves the queue with its last error. */
export const QUEUE_MAX_ATTEMPTS = 5;
/** Notes marked at once for the full XML. */
export const QUEUE_MAX_IDS = 100;

export interface QueueOutcome {
  /** Notes whose full XML arrived in this run. */
  fetched: number;
  /** Tried, not there yet: they stay in the queue (or leave it after the last try). */
  pending: number;
  /** The key queries of the hour are used up: the queue goes on after this moment. */
  limitedUntil: Date | null;
}

type BringOutcome =
  | { kind: 'full' }
  | { kind: 'pending' }
  | { kind: 'limited'; retryAt: Date | null };

export interface SyncOutcome {
  state: PurchaseNoteSyncState;
  /** Documents read in this run. */
  received: number;
  /** The one-hour wait of the SEFAZ was still on: nothing was asked. */
  waited: boolean;
}

export interface RecoverNsuOutcome {
  nsu: string;
  result: 'documents' | 'empty' | 'throttled' | 'rejected';
  /** Documents read and kept (notes and events). */
  kept: number;
  /** Documents of a kind RGNotas does not read (a CT-e event, for example). */
  ignored: number;
  message?: string;
}

export interface RequestXmlOutcome {
  note: PurchaseNote;
  /** The ciência is registered but the SEFAZ did not hand the full XML yet: try again later. */
  pending: boolean;
}

export interface PurchaseNoteImportInput {
  markupPercent: number;
  addToStock: boolean;
  dryRun: boolean;
}

function notFound(): NotFoundException {
  return new NotFoundException({
    code: 'PURCHASE_NOTE_NOT_FOUND',
    message: 'Nota de compra não encontrada',
  });
}

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: 'PURCHASE_NOTES_SEFAZ_UNAVAILABLE',
    message: 'A SEFAZ não respondeu agora; tente de novo em alguns minutos',
  });
}

function alreadyAnswered(): ConflictException {
  return new ConflictException({
    code: 'PURCHASE_NOTE_ALREADY_ANSWERED',
    message: 'Esta nota já foi respondida à SEFAZ',
  });
}

/** The highest of two NSUs (15 digits): the reading never goes back. */
function maxNsu(a: string, b: string): string {
  const left = padNsu(a);
  const right = padNsu(b);
  return left >= right ? left : right;
}

/**
 * The purchase NF-e the SEFAZ has for a company: reads them by NSU (summary first), asks for the
 * full XML of one note (registering the "Ciência da Operação" only then, and only when the person
 * asks), and hands the full XML to the existing purchase XML import, which saves nothing without the
 * person's confirmation.
 */
@Injectable()
export class PurchaseNotesService {
  constructor(
    private readonly repository: PurchaseNotesRepository,
    private readonly gateway: PurchaseNotesGateway,
    private readonly companies: CompanyService,
    private readonly preconditions: NfeEmissionPreconditions,
    private readonly productImport: ProductImportService,
  ) {}

  /** Replaced in tests. */
  clock: () => Date = () => new Date();

  /** Production stays closed while the NF-e production switch (or the account release) is off. */
  private async assertEnvironment(scope: NoteScope): Promise<void> {
    if (scope.environment !== 'live') return;
    if (!this.preconditions.productionEnabled()) throw nfeProductionDisabled();
    const blocked = await this.preconditions.checkAccount(
      scope.tenantId,
      scope.environment,
      55,
    );
    if (blocked)
      throw new UnprocessableEntityException({
        code: blocked.code,
        message: blocked.message,
        type: 'configuration',
        details: blocked.details,
      });
  }

  private async recipient(scope: NoteScope): Promise<RecipientCompany> {
    const company = await this.companies.findById(
      scope.companyId,
      scope.tenantId,
      scope.environment,
    );
    const cnpj = company.taxId.replace(/\D/g, '');
    const uf = company.addressState?.trim().toUpperCase() ?? '';
    if (cnpj.length !== 14 || !isUf(uf))
      throw new UnprocessableEntityException({
        code: 'PURCHASE_NOTES_COMPANY_NOT_SUPPORTED',
        message:
          'A busca de notas de compra precisa de uma empresa com CNPJ e UF cadastrados',
        type: 'configuration',
      });
    return { ...scope, cnpj, uf };
  }

  /** Runs a gateway call, turning a certificate problem into the 422 the NF-e routes use. */
  private async call<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof RecipientCertificateError) {
        const problem = certificateProblemOf(error.reason);
        throw nfeCertificateProblem(problem.code, problem.message);
      }
      throw error;
    }
  }

  syncState(scope: NoteScope): Promise<PurchaseNoteSyncState> {
    return this.repository.syncState(scope);
  }

  async setAutoSync(
    scope: NoteScope,
    autoSync: boolean,
  ): Promise<PurchaseNoteSyncState> {
    if (autoSync) {
      await this.assertEnvironment(scope);
      await this.recipient(scope);
    }
    return this.repository.saveSyncState(scope, { autoSync });
  }

  list(scope: NoteScope, page: number, pageSize: number) {
    return this.repository.list({ ...scope, page, pageSize });
  }

  /** Reads what is new at the SEFAZ, respecting its one-hour wait. */
  async sync(scope: NoteScope): Promise<SyncOutcome> {
    await this.assertEnvironment(scope);
    const company = await this.recipient(scope);
    let state = await this.repository.syncState(scope);
    const now = this.clock();
    if (state.nextAllowedAt && state.nextAllowedAt > now)
      return { state, received: 0, waited: true };

    let received = 0;
    let lastNsu = state.lastNsu;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const answer = await this.call(() =>
        this.gateway.distribute(company, lastNsu),
      );
      if (answer.kind === 'documents') {
        received += await this.store(scope, answer, state.autoRequestXml);
        lastNsu = maxNsu(lastNsu, answer.ultNsu);
        const caughtUp = lastNsu >= padNsu(answer.maxNsu);
        state = await this.repository.saveSyncState(scope, {
          lastNsu,
          maxNsu: maxNsu(state.maxNsu, answer.maxNsu),
          lastSyncedAt: now,
          lastResult: 'documents',
          lastMessage: null,
          nextAllowedAt: caughtUp
            ? new Date(now.getTime() + SEFAZ_WAIT_MS)
            : null,
        });
        if (caughtUp || answer.documents.length === 0) break;
        continue;
      }
      state = await this.repository.saveSyncState(
        scope,
        this.stop(answer, lastNsu, state, now),
      );
      break;
    }
    return { state, received, waited: false };
  }

  private stop(
    answer: Exclude<DistributionAnswer, { kind: 'documents' }>,
    lastNsu: string,
    state: PurchaseNoteSyncState,
    now: Date,
  ): Partial<PurchaseNoteSyncState> {
    const wait = new Date(now.getTime() + SEFAZ_WAIT_MS);
    if (answer.kind === 'empty')
      return {
        lastNsu: maxNsu(lastNsu, answer.ultNsu),
        maxNsu: maxNsu(state.maxNsu, answer.maxNsu),
        lastSyncedAt: now,
        lastResult: 'empty',
        lastMessage: null,
        nextAllowedAt: wait,
      };
    if (answer.kind === 'throttled')
      return {
        lastSyncedAt: now,
        lastResult: 'throttled',
        lastMessage: answer.reason,
        nextAllowedAt: wait,
      };
    if (answer.kind === 'rejected')
      return {
        lastSyncedAt: now,
        lastResult: 'rejected',
        lastMessage: `${answer.cStat} ${answer.reason}`.trim().slice(0, 300),
        nextAllowedAt: wait,
      };
    return { lastSyncedAt: now, lastResult: 'unavailable', lastMessage: null };
  }

  /** Saves the documents of one lot; a cancellation event marks its note. Returns how many notes. */
  private async store(
    scope: NoteScope,
    answer: Extract<DistributionAnswer, { kind: 'documents' }>,
    autoRequestXml = false,
  ): Promise<number> {
    let notes = 0;
    const summaries: string[] = [];
    for (const document of answer.documents) {
      if (document.kind === 'summary') {
        await this.repository.upsert(
          scope,
          document.summary,
          document.nsu,
          null,
        );
        if (document.summary.status === 'authorized')
          summaries.push(document.summary.accessKey);
        notes++;
      } else if (document.kind === 'full') {
        await this.repository.upsert(
          scope,
          document.summary,
          document.nsu,
          document.xml,
        );
        notes++;
      } else if (document.kind === 'event') {
        const { nsu, kind: _kind, xml, ...event } = document;
        await this.repository.saveEvent(scope, event, nsu, xml);
        if (document.eventType === CANCEL_EVENT)
          await this.repository.markCancelled(scope, document.accessKey);
      }
    }
    if (autoRequestXml)
      await this.repository.queueXmlRequests(scope, { accessKeys: summaries });
    return notes;
  }

  /**
   * Asked by the person for one note: registers the "Ciência da Operação" (once) and asks the SEFAZ
   * for the full XML. The ciência only says the note was seen; it confirms nothing.
   */
  async requestXml(scope: NoteScope, id: string): Promise<RequestXmlOutcome> {
    const note = await this.repository.find(scope, id);
    if (!note) throw notFound();
    if (note.hasFullXml) return { note, pending: false };
    if (note.status !== 'authorized')
      throw new ConflictException({
        code: 'PURCHASE_NOTE_NOT_AUTHORIZED',
        message:
          'Esta nota foi cancelada ou denegada; o XML completo não está disponível',
      });
    await this.assertEnvironment(scope);
    const company = await this.recipient(scope);

    const outcome = await this.bringFull(scope, company, note);
    if (outcome.kind === 'limited') throw keyLimit(outcome.retryAt);
    const updated = (await this.repository.find(scope, id)) ?? note;
    return { note: updated, pending: !updated.hasFullXml };
  }

  /**
   * The ciência (once) and the query by key that brings the full XML. Throws the 422 or 503 of a
   * rejected or unanswered ciência; a used-up hour of key queries comes back as `limited`.
   */
  private async bringFull(
    scope: NoteScope,
    company: RecipientCompany,
    note: PurchaseNote,
  ): Promise<BringOutcome> {
    if (!note.awarenessSentAt) {
      const answer = await this.call(() =>
        this.gateway.sendAwareness(company, note.accessKey),
      );
      if (answer.kind === 'unavailable') throw unavailable();
      if (answer.kind === 'rejected')
        throw new UnprocessableEntityException({
          code: 'PURCHASE_NOTE_AWARENESS_REJECTED',
          message:
            `A SEFAZ recusou a ciência da operação: ${answer.cStat} ${answer.reason}`.trim(),
          details: { cStat: answer.cStat },
        });
      await this.repository.markAwareness(
        scope,
        note.id,
        answer.protocol ?? null,
      );
    }

    const slot = await this.repository.takeKeyQuery(
      scope,
      this.clock(),
      KEY_QUERIES_PER_HOUR,
    );
    if (!slot.allowed) return { kind: 'limited', retryAt: slot.retryAt };
    const answer = await this.call(() =>
      this.gateway.consultKey(company, note.accessKey),
    );
    if (answer.kind === 'documents') {
      for (const document of answer.documents)
        if (
          document.kind === 'full' &&
          document.summary.accessKey === note.accessKey
        )
          await this.repository.upsert(
            scope,
            document.summary,
            null,
            document.xml,
          );
    }
    const after = await this.repository.find(scope, note.id);
    return after?.hasFullXml ? { kind: 'full' } : { kind: 'pending' };
  }

  /** Every new note goes into the queue of full XML requests (each gets its Ciência). */
  async setAutoRequestXml(
    scope: NoteScope,
    autoRequestXml: boolean,
  ): Promise<PurchaseNoteSyncState> {
    if (autoRequestXml) {
      await this.assertEnvironment(scope);
      await this.recipient(scope);
    }
    return this.repository.saveSyncState(scope, { autoRequestXml });
  }

  /**
   * "Pedir XML completo" of the marked notes: they go into the queue, which registers the Ciência
   * and asks for the full XML in the background, at most 20 key queries per hour.
   */
  async queueXml(
    scope: NoteScope,
    ids: string[],
  ): Promise<{ queued: number; skipped: number }> {
    const unique = [...new Set(ids)];
    if (unique.length === 0 || unique.length > QUEUE_MAX_IDS)
      throw new UnprocessableEntityException({
        code: 'PURCHASE_NOTES_QUEUE_INVALID',
        message: `Marque de 1 a ${QUEUE_MAX_IDS} notas`,
      });
    await this.assertEnvironment(scope);
    await this.recipient(scope);
    const queued = await this.repository.queueXmlRequests(scope, {
      ids: unique,
    });
    return { queued: queued.length, skipped: unique.length - queued.length };
  }

  /**
   * "Recuperar NSU": reads one NSU again (`consNSU`), for a document the reading passed without
   * keeping it. Only NSUs the SEFAZ already handed out; counts in the 20 queries per hour.
   */
  async recoverNsu(scope: NoteScope, nsu: string): Promise<RecoverNsuOutcome> {
    const wanted = padNsu(nsu);
    const state = await this.repository.syncState(scope);
    if (
      !/^\d{1,15}$/.test(nsu) ||
      wanted === padNsu('0') ||
      wanted > padNsu(state.maxNsu)
    )
      throw new UnprocessableEntityException({
        code: 'PURCHASE_NOTES_NSU_INVALID',
        message: 'Esse NSU ainda não foi entregue pela SEFAZ para esta empresa',
      });
    await this.assertEnvironment(scope);
    const company = await this.recipient(scope);
    const slot = await this.repository.takeKeyQuery(
      scope,
      this.clock(),
      KEY_QUERIES_PER_HOUR,
    );
    if (!slot.allowed) throw keyLimit(slot.retryAt);
    const answer = await this.call(() =>
      this.gateway.consultNsu(company, wanted),
    );
    if (answer.kind === 'documents') {
      await this.store(scope, answer, state.autoRequestXml);
      const kept = answer.documents.filter((d) => d.kind !== 'ignored').length;
      return {
        nsu: wanted,
        result: 'documents',
        kept,
        ignored: answer.documents.length - kept,
      };
    }
    if (answer.kind === 'unavailable') throw unavailable();
    return {
      nsu: wanted,
      result: answer.kind,
      kept: 0,
      ignored: 0,
      message: answer.kind === 'empty' ? undefined : answer.reason,
    };
  }

  /** One run of the queue of one company (the worker calls it every ten minutes). */
  async processXmlQueue(scope: NoteScope): Promise<QueueOutcome> {
    await this.assertEnvironment(scope);
    const company = await this.recipient(scope);
    const outcome: QueueOutcome = {
      fetched: 0,
      pending: 0,
      limitedUntil: null,
    };
    for (const queued of await this.repository.nextQueued(scope, QUEUE_BATCH)) {
      const note = await this.repository.find(scope, queued.id);
      if (!note) continue;
      const lastTry = queued.attempts + 1 >= QUEUE_MAX_ATTEMPTS;
      if (note.status !== 'authorized') {
        await this.repository.markQueueAttempt(
          scope,
          note.id,
          'A nota foi cancelada ou denegada',
          true,
        );
        continue;
      }
      let result: BringOutcome;
      try {
        result = await this.bringFull(scope, company, note);
      } catch (error) {
        // A problem of the company (certificate, production closed) stops its queue for this run
        // and costs the note no try.
        if (isConfigurationProblem(error)) break;
        const rejected =
          error instanceof UnprocessableEntityException ||
          error instanceof ConflictException;
        await this.repository.markQueueAttempt(
          scope,
          note.id,
          errorMessage(error),
          rejected || lastTry,
        );
        continue;
      }
      if (result.kind === 'limited') {
        outcome.limitedUntil = result.retryAt;
        break;
      }
      if (result.kind === 'full') outcome.fetched++;
      else {
        outcome.pending++;
        await this.repository.markQueueAttempt(
          scope,
          note.id,
          'A SEFAZ ainda não liberou o XML completo',
          lastTry,
        );
      }
    }
    return outcome;
  }

  /**
   * The conclusive answer of the company to a purchase note, once: confirmed (the goods arrived),
   * unknown (the company did not buy it) or not done (bought but the operation did not happen, with
   * a reason of 15 to 255 characters). It goes to the Ambiente Nacional with the company's
   * certificate, like the ciência, and is only recorded when the SEFAZ registers it.
   */
  async manifest(
    scope: NoteScope,
    id: string,
    kind: PurchaseNoteManifestation,
    reason?: string | null,
  ): Promise<PurchaseNote> {
    const note = await this.repository.find(scope, id);
    if (!note) throw notFound();
    if (note.manifestation) throw alreadyAnswered();
    if (note.status !== 'authorized')
      throw new ConflictException({
        code: 'PURCHASE_NOTE_NOT_AUTHORIZED',
        message: 'Esta nota foi cancelada ou denegada; não há o que responder',
      });
    const text = kind === 'not_done' ? (reason ?? '').trim() : null;
    if (
      text !== null &&
      (text.length < NOT_DONE_REASON_MIN || text.length > NOT_DONE_REASON_MAX)
    )
      throw new UnprocessableEntityException({
        code: 'PURCHASE_NOTE_REASON_INVALID',
        message: `Diga o motivo com ${NOT_DONE_REASON_MIN} a ${NOT_DONE_REASON_MAX} caracteres`,
      });
    await this.assertEnvironment(scope);
    const company = await this.recipient(scope);

    const answer = await this.call(() =>
      this.gateway.sendManifestation(company, note.accessKey, kind, text),
    );
    if (answer.kind === 'unavailable') throw unavailable();
    if (answer.kind === 'rejected')
      throw new UnprocessableEntityException({
        code: 'PURCHASE_NOTE_MANIFESTATION_REJECTED',
        message:
          `A SEFAZ recusou a resposta à nota: ${answer.cStat} ${answer.reason}`.trim(),
        details: { cStat: answer.cStat },
      });
    const recorded = await this.repository.markManifestation(scope, id, {
      kind,
      reason: text,
      protocol: answer.protocol ?? null,
    });
    if (!recorded) throw alreadyAnswered();
    return (await this.repository.find(scope, id)) ?? note;
  }

  async xml(
    scope: NoteScope,
    id: string,
  ): Promise<{ name: string; xml: string }> {
    const note = await this.repository.find(scope, id);
    if (!note) throw notFound();
    const xml = await this.repository.fullXml(scope, id);
    if (!xml) throw xmlMissing();
    return { name: `${note.accessKey}-procNFe.xml`, xml };
  }

  /**
   * "Devolver ao fornecedor": the devolução draft read from the full XML (the supplier as recipient,
   * the items with the devolução CFOP). Nothing is saved or sent; the person issues the NF-e.
   */
  async returnDraft(
    scope: NoteScope,
    id: string,
  ): Promise<PurchaseReturnDraft> {
    const note = await this.repository.find(scope, id);
    if (!note) throw notFound();
    if (note.status === 'cancelled')
      throw new ConflictException({
        code: 'PURCHASE_NOTE_CANCELLED',
        message: 'O fornecedor cancelou esta nota; não há o que devolver',
      });
    const xml =
      note.status === 'authorized'
        ? await this.repository.fullXml(scope, id)
        : null;
    if (note.status === 'authorized' && !xml) throw xmlMissing();
    const draft = xml ? purchaseReturnDraft(xml) : null;
    if (!draft || draft.items.length === 0)
      throw new ConflictException({
        code: 'PURCHASE_NOTE_NOT_RETURNABLE',
        message: 'O XML desta nota não é de uma NF-e de venda do fornecedor',
      });
    return { ...draft, accessKey: note.accessKey };
  }

  /** Every event the SEFAZ distributed for one note (cancelamento, carta de correção...). */
  async events(scope: NoteScope, id: string): Promise<PurchaseNoteEvent[]> {
    const note = await this.repository.find(scope, id);
    if (!note) throw notFound();
    return this.repository.events(scope, note.accessKey);
  }

  async eventXml(
    scope: NoteScope,
    eventId: string,
  ): Promise<{ name: string; xml: string }> {
    const event = await this.repository.eventXml(scope, eventId);
    if (!event)
      throw new NotFoundException({
        code: 'PURCHASE_NOTE_EVENT_NOT_FOUND',
        message: 'Evento não encontrado',
      });
    return {
      name: `${event.accessKey}-${event.eventType}-${event.sequence}-evento.xml`,
      xml: event.xml,
    };
  }

  /**
   * The full XML into the products, through the purchase XML import: `dryRun` shows what would be
   * saved, and only the person's confirmation (a second call without it) saves. The stock of one note
   * is added once.
   */
  async import(
    scope: NoteScope,
    id: string,
    input: PurchaseNoteImportInput,
  ): Promise<ProductImportResult> {
    const note = await this.repository.find(scope, id);
    if (!note) throw notFound();
    const xml = await this.repository.fullXml(scope, id);
    if (!xml) throw xmlMissing();
    if (input.addToStock && note.stockAddedAt)
      throw new ConflictException({
        code: 'PURCHASE_NOTE_STOCK_ALREADY_ADDED',
        message: 'O estoque desta nota já foi somado',
      });
    const company = await this.companies.findById(
      scope.companyId,
      scope.tenantId,
      scope.environment,
    );
    const result = await this.productImport.importXml({
      companyId: scope.companyId,
      tenantId: scope.tenantId,
      companyTaxId: company.taxId,
      files: [
        { name: `${note.accessKey}.xml`, bytes: Buffer.from(xml, 'utf8') },
      ],
      markupPercent: input.markupPercent,
      addToStock: input.addToStock,
      dryRun: input.dryRun,
    });
    if (!result.dryRun)
      await this.repository.markImported(scope, id, input.addToStock);
    return result;
  }
}

function keyLimit(retryAt: Date | null): HttpException {
  return new HttpException(
    {
      code: 'PURCHASE_NOTES_KEY_LIMIT',
      message:
        'A SEFAZ permite 20 consultas por chave por hora e elas acabaram; tente de novo mais tarde',
      details: { retryAt: retryAt?.toISOString() ?? null },
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

function errorMessage(error: unknown): string {
  const response = (error as { response?: { message?: unknown } })?.response;
  return typeof response?.message === 'string'
    ? response.message
    : 'A SEFAZ não respondeu agora';
}

function isConfigurationProblem(error: unknown): boolean {
  return (
    (error as { response?: { type?: unknown } })?.response?.type ===
    'configuration'
  );
}

function xmlMissing(): ConflictException {
  return new ConflictException({
    code: 'PURCHASE_NOTE_XML_MISSING',
    message: 'Peça o XML completo desta nota antes de importar',
  });
}
