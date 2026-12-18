import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUserService } from '@/modules/auth/application/auth-user.service';
import {
  CashSessionAlreadyOpenError,
  CashSessionsRepository,
  cashDifference,
  cashTotals,
  type CashMovement,
  type CashMovementKind,
  type CashSession,
  type CashSessionDetail,
  type CashSessionScope,
} from '../domain/cash-session';

/** The person acting: who opens, moves or closes the register. */
export interface CashActor {
  authUserId: string;
}

/** The registers listed at once. */
export const CASH_SESSIONS_PAGE = 50;

const companyNotFound = () =>
  new NotFoundException({
    code: 'COMPANY_NOT_FOUND',
    message: 'Company not found',
  });

const sessionNotFound = () =>
  new NotFoundException({
    code: 'CASH_SESSION_NOT_FOUND',
    message: 'Cash register not found',
  });

const notOpen = () =>
  new ConflictException({
    code: 'CASH_SESSION_CLOSED',
    message: 'This cash register is already closed',
  });

/** Caixa por operador: open with a float, sangria and reforço, close counting the cash. */
@Injectable()
export class CashSessionsService {
  constructor(
    private readonly repository: CashSessionsRepository,
    private readonly users: AuthUserService,
  ) {}

  private async nameOf(actor: CashActor): Promise<string> {
    const user = await this.users.findById(actor.authUserId);
    const name = user?.name?.trim() || user?.email || 'Operador';
    return name.slice(0, 200);
  }

  private async company(scope: CashSessionScope, companyId: string) {
    if (!(await this.repository.companyBelongs(scope, companyId)))
      throw companyNotFound();
  }

  private async session(
    scope: CashSessionScope,
    companyId: string,
    id: string,
  ): Promise<CashSession> {
    await this.company(scope, companyId);
    const session = await this.repository.find(scope, companyId, id);
    if (!session) throw sessionNotFound();
    return session;
  }

  async open(
    scope: CashSessionScope,
    actor: CashActor,
    companyId: string,
    openingFloat: string,
  ): Promise<CashSessionDetail> {
    await this.company(scope, companyId);
    try {
      const session = await this.repository.open(scope, {
        companyId,
        operatorId: actor.authUserId,
        operatorName: await this.nameOf(actor),
        openingFloat,
      });
      return this.detailOf(scope, session);
    } catch (error) {
      if (error instanceof CashSessionAlreadyOpenError)
        throw new ConflictException({
          code: 'CASH_SESSION_ALREADY_OPEN',
          message: 'You already have an open cash register in this company',
        });
      throw error;
    }
  }

  /** The register this person has open in the company, or null. */
  async current(
    scope: CashSessionScope,
    actor: CashActor,
    companyId: string,
  ): Promise<CashSessionDetail | null> {
    await this.company(scope, companyId);
    const session = await this.repository.current(
      scope,
      companyId,
      actor.authUserId,
    );
    return session ? this.detailOf(scope, session) : null;
  }

  async list(
    scope: CashSessionScope,
    companyId: string,
  ): Promise<CashSession[]> {
    await this.company(scope, companyId);
    return this.repository.list(scope, companyId, CASH_SESSIONS_PAGE);
  }

  async detail(
    scope: CashSessionScope,
    companyId: string,
    id: string,
  ): Promise<CashSessionDetail> {
    return this.detailOf(scope, await this.session(scope, companyId, id));
  }

  async move(
    scope: CashSessionScope,
    actor: CashActor,
    companyId: string,
    id: string,
    input: { kind: CashMovementKind; amount: string; note: string | null },
  ): Promise<CashMovement> {
    await this.session(scope, companyId, id);
    const movement = await this.repository.addMovement(scope, id, {
      ...input,
      userName: await this.nameOf(actor),
    });
    if (!movement) throw notOpen();
    return movement;
  }

  /** Ties a NFC-e just issued at the register; the sale itself never depends on it. */
  async attach(
    scope: CashSessionScope,
    companyId: string,
    id: string,
    nfeDocumentId: string,
  ): Promise<void> {
    const session = await this.session(scope, companyId, id);
    if (session.closedAt !== null) throw notOpen();
    if (!(await this.repository.attachNote(scope, session, nfeDocumentId)))
      throw new NotFoundException({
        code: 'NFCE_NOT_FOUND',
        message: 'NFC-e not found in this company',
      });
  }

  async close(
    scope: CashSessionScope,
    actor: CashActor,
    companyId: string,
    id: string,
    input: { countedCash: string; note: string | null },
  ): Promise<CashSessionDetail> {
    const session = await this.session(scope, companyId, id);
    if (session.closedAt !== null) throw notOpen();
    const { totals } = cashTotals(
      session.openingFloat,
      await this.repository.notes(scope, id),
      await this.repository.movements(scope, id),
    );
    const closed = await this.repository.close(scope, id, {
      countedCash: input.countedCash,
      expectedCash: totals.expectedCash,
      closedByName: await this.nameOf(actor),
      note: input.note,
    });
    if (!closed) throw notOpen();
    return this.detailOf(scope, closed);
  }

  private async detailOf(
    scope: CashSessionScope,
    session: CashSession,
  ): Promise<CashSessionDetail> {
    const [notes, movements] = await Promise.all([
      this.repository.notes(scope, session.id),
      this.repository.movements(scope, session.id),
    ]);
    const { sales, totals } = cashTotals(
      session.openingFloat,
      notes,
      movements,
    );
    // Once closed, the expected cash is the one fixed at the closing.
    if (session.expectedCash !== null)
      totals.expectedCash = session.expectedCash;
    return {
      ...session,
      movements,
      sales,
      totals,
      difference: cashDifference(session),
    };
  }
}
