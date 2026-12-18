import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  ReceivablesRepository,
  type Receivable,
  type ReceivableFilter,
  type ReceivableSummary,
} from '../domain/receivable';
import {
  PixChargeService,
  dueDateFrom,
  toPixChargeView,
  type DocumentGuard,
  type PixChargeView,
} from './pix-charge.service';

export const RECEIVABLE_FILTERS: readonly ReceivableFilter[] = [
  'open',
  'overdue',
  'paid',
  'cancelled',
  'all',
];

export interface ReceivableListInput {
  filter?: ReceivableFilter;
  companyId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ReceivableView extends PixChargeView {
  companyId: string;
  /** Open and past the due date. */
  overdue: boolean;
}

export interface ReceivableList {
  items: ReceivableView[];
  total: number;
  summary: ReceivableSummary;
  /** YYYY-MM-DD in São Paulo: "overdue" is measured against it. */
  today: string;
}

const anyDocument: DocumentGuard = () => undefined;

/** "Contas a receber": what the notes still have to receive, and what was received. */
@Injectable()
export class ReceivablesService {
  constructor(
    private readonly repo: ReceivablesRepository,
    private readonly charges: PixChargeService,
  ) {}

  today(): string {
    return dueDateFrom(this.charges.now(), 0);
  }

  view(receivable: Receivable, today = this.today()): ReceivableView {
    return {
      ...toPixChargeView(receivable),
      companyId: receivable.companyId,
      overdue: receivable.status === 'open' && receivable.dueDate < today,
    };
  }

  async list(
    tenantId: string,
    environment: ExecutionEnvironment,
    input: ReceivableListInput,
  ): Promise<ReceivableList> {
    const today = this.today();
    const filter = input.filter ?? 'open';
    const search = input.search?.trim().slice(0, 100) || undefined;
    const [page, summary] = await Promise.all([
      this.repo.list(tenantId, environment, {
        filter,
        today,
        companyId: input.companyId,
        search,
        limit: Math.min(Math.max(input.limit ?? 50, 1), 200),
        offset: Math.max(input.offset ?? 0, 0),
      }),
      this.repo.summary(tenantId, environment, today),
    ]);
    return {
      items: page.items.map((item) => this.view(item, today)),
      total: page.total,
      summary,
      today,
    };
  }

  private async open(
    id: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    guard: DocumentGuard,
  ): Promise<Receivable> {
    const receivable = await this.repo.byId(id, tenantId);
    if (!receivable || receivable.environment !== environment)
      throw new NotFoundException({
        code: 'RECEIVABLE_NOT_FOUND',
        message: 'Receivable not found',
      });
    guard(receivable.documentType);
    return receivable;
  }

  /** One receivable of the environment (404 when it is another tenant's or environment's). */
  async get(
    id: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    guard: DocumentGuard = anyDocument,
  ): Promise<ReceivableView> {
    return this.view(await this.open(id, tenantId, environment, guard));
  }

  /** "Recebi": paid outside the Pix (cash, transfer, card), on `paidAt` (default now). */
  async markPaid(
    id: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    paidAt?: string,
    guard: DocumentGuard = anyDocument,
  ): Promise<ReceivableView> {
    const receivable = await this.open(id, tenantId, environment, guard);
    let when: Date | undefined;
    if (paidAt) {
      when = new Date(
        paidAt.length === 10 ? `${paidAt}T12:00:00-03:00` : paidAt,
      );
      if (Number.isNaN(when.getTime()) || when.getTime() > Date.now() + 60_000)
        throw new BadRequestException({
          code: 'RECEIVABLE_PAID_AT_INVALID',
          message: 'The payment date must be a valid date, not in the future',
        });
    }
    await this.charges.close(receivable, 'paid', when);
    return this.view((await this.repo.byId(id, tenantId))!);
  }

  async cancel(
    id: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    guard: DocumentGuard = anyDocument,
  ): Promise<void> {
    const receivable = await this.open(id, tenantId, environment, guard);
    await this.charges.close(receivable, 'cancel');
  }

  async setRemind(
    id: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    remind: boolean,
    guard: DocumentGuard = anyDocument,
  ): Promise<ReceivableView> {
    const receivable = await this.open(id, tenantId, environment, guard);
    if (remind && !receivable.customerEmail)
      throw new BadRequestException({
        code: 'CUSTOMER_EMAIL_MISSING',
        message: 'The receivable has no customer e-mail to remind',
      });
    const updated = await this.repo.setRemind(id, tenantId, remind);
    return this.view(updated!);
  }
}
