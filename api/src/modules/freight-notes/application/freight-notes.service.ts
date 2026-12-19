import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { CteDistributionAnswer } from '@/infra/external/cte/cte-distribution';
import { padNsu } from '@/infra/external/nfe/sefaz/dfe-distribution';
import { isUf } from '@/infra/external/nfe/sefaz/uf';
import { CompanyService } from '@/modules/company/application/company.service';
import { NfeEmissionPreconditions } from '@/modules/fiscal-core/application/nfe-emission-preconditions';
import { dayStart } from '@/modules/fiscal-events/application/fiscal-events.service';
import {
  nfeCertificateProblem,
  nfeProductionDisabled,
} from '@/modules/nfe/application/nfe-errors';
import { certificateProblemOf } from '@/modules/nfe/application/nfe-event-context';
import { RecipientCertificateError } from '@/modules/purchase-notes/domain/recipient-certificate.error';
import {
  FreightNotesGateway,
  FreightNotesRepository,
  type FreightCompany,
  type FreightScope,
  type FreightSyncState,
} from '../domain/freight-note';

/** The Ambiente Nacional asks for one hour between queries after "nothing new" (137) or a 656. */
export const CTE_WAIT_MS = 60 * 60_000;
/** Lots of up to 50 documents: five per run keeps a run short; the next run goes on. */
export const CTE_MAX_ROUNDS = 5;
const DAY_MS = 86_400_000;
const CANCEL_EVENT = '110111';

export interface FreightSyncOutcome {
  state: FreightSyncState;
  /** CT-e read in this run. */
  received: number;
  /** The one-hour wait was still on: nothing was asked. */
  waited: boolean;
}

export interface FreightListQuery {
  from?: string;
  to?: string;
  takerOnly?: boolean;
  page: number;
  pageSize: number;
}

function maxNsu(a: string, b: string): string {
  const left = padNsu(a);
  const right = padNsu(b);
  return left >= right ? left : right;
}

/**
 * CT-e de frete: reads by NSU the CT-e the Ambiente Nacional has for the company (and their
 * events), on the person's click or once an hour when the company turns that on, and never sends
 * anything else to the SEFAZ.
 */
@Injectable()
export class FreightNotesService {
  constructor(
    private readonly repository: FreightNotesRepository,
    private readonly gateway: FreightNotesGateway,
    private readonly companies: CompanyService,
    private readonly preconditions: NfeEmissionPreconditions,
  ) {}

  /** Replaced in tests. */
  clock: () => Date = () => new Date();

  /** Production stays closed while the NF-e production switch is off, as for purchase notes. */
  private assertEnvironment(scope: FreightScope): void {
    if (scope.environment === 'live' && !this.preconditions.productionEnabled())
      throw nfeProductionDisabled();
  }

  private async company(scope: FreightScope): Promise<FreightCompany> {
    const company = await this.companies.findById(
      scope.companyId,
      scope.tenantId,
      scope.environment,
    );
    const cnpj = company.taxId.replace(/\D/g, '');
    const uf = company.addressState?.trim().toUpperCase() ?? '';
    if (cnpj.length !== 14 || !isUf(uf))
      throw new UnprocessableEntityException({
        code: 'FREIGHT_NOTES_COMPANY_NOT_SUPPORTED',
        message:
          'A busca de CT-e precisa de uma empresa com CNPJ e UF cadastrados',
        type: 'configuration',
      });
    return { ...scope, cnpj, uf };
  }

  async list(scope: FreightScope, query: FreightListQuery) {
    const from = query.from ? dayStart(query.from, 'from') : undefined;
    const to = query.to
      ? new Date(dayStart(query.to, 'to').getTime() + DAY_MS)
      : undefined;
    return this.repository.list(scope, {
      from,
      to,
      takerOnly: query.takerOnly,
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  syncState(scope: FreightScope): Promise<FreightSyncState> {
    return this.repository.syncState(scope);
  }

  async setAutoSync(
    scope: FreightScope,
    autoSync: boolean,
  ): Promise<FreightSyncState> {
    if (autoSync) {
      this.assertEnvironment(scope);
      await this.company(scope);
    }
    return this.repository.saveSyncState(scope, { autoSync });
  }

  /** Reads what is new, respecting the one-hour wait of the Ambiente Nacional. */
  async sync(scope: FreightScope): Promise<FreightSyncOutcome> {
    this.assertEnvironment(scope);
    const company = await this.company(scope);
    let state = await this.repository.syncState(scope);
    const now = this.clock();
    if (state.nextAllowedAt && state.nextAllowedAt > now)
      return { state, received: 0, waited: true };

    let received = 0;
    let lastNsu = state.lastNsu;
    for (let round = 0; round < CTE_MAX_ROUNDS; round++) {
      const answer = await this.call(() =>
        this.gateway.distribute(company, lastNsu),
      );
      if (answer.kind === 'documents') {
        received += await this.store(scope, answer);
        lastNsu = maxNsu(lastNsu, answer.ultNsu);
        const caughtUp = lastNsu >= padNsu(answer.maxNsu);
        state = await this.repository.saveSyncState(scope, {
          lastNsu,
          maxNsu: maxNsu(state.maxNsu, answer.maxNsu),
          lastSyncedAt: now,
          lastResult: 'documents',
          lastMessage: null,
          nextAllowedAt: caughtUp
            ? new Date(now.getTime() + CTE_WAIT_MS)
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
    answer: Exclude<CteDistributionAnswer, { kind: 'documents' }>,
    lastNsu: string,
    state: FreightSyncState,
    now: Date,
  ): Partial<FreightSyncState> {
    const wait = new Date(now.getTime() + CTE_WAIT_MS);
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

  /** Saves one lot; a cancellation marks its CT-e. Returns how many CT-e. */
  private async store(
    scope: FreightScope,
    answer: Extract<CteDistributionAnswer, { kind: 'documents' }>,
  ): Promise<number> {
    let notes = 0;
    for (const document of answer.documents) {
      if (document.kind === 'cte') {
        await this.repository.upsertNote(
          scope,
          document.data,
          document.nsu,
          document.xml,
        );
        notes++;
      } else if (document.kind === 'event') {
        await this.repository.saveEvent(
          scope,
          document.data,
          document.nsu,
          document.xml,
        );
        if (document.data.eventType === CANCEL_EVENT)
          await this.repository.markCancelled(scope, document.data.accessKey);
      }
    }
    return notes;
  }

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

  async noteXml(scope: FreightScope, id: string) {
    return (await this.repository.noteXml(scope, id)) ?? this.notFound();
  }

  async eventXml(scope: FreightScope, id: string) {
    return (await this.repository.eventXml(scope, id)) ?? this.notFound();
  }

  private notFound(): never {
    throw new NotFoundException({
      code: 'FREIGHT_NOTE_NOT_FOUND',
      message: 'CT-e não encontrado',
    });
  }
}
