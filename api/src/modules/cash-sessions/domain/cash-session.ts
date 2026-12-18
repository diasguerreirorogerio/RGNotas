import { Decimal } from '@/shared/types/money';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  summarizeCashDay,
  type CashDayNote,
  type CashDaySummary,
} from '@/modules/nfe/domain/nfce-cash-day';

export interface CashSessionScope {
  tenantId: string;
  environment: ExecutionEnvironment;
}

export type CashMovementKind = 'withdrawal' | 'supply';

export interface CashSession {
  id: string;
  companyId: string;
  operatorId: string;
  operatorName: string;
  openedAt: string;
  /** Troco inicial, "100.00". */
  openingFloat: string;
  closedAt: string | null;
  closedByName: string | null;
  countedCash: string | null;
  expectedCash: string | null;
  note: string | null;
}

export interface CashMovement {
  id: string;
  kind: CashMovementKind;
  amount: string;
  note: string | null;
  userName: string;
  createdAt: string;
}

export interface CashSessionTotals {
  openingFloat: string;
  supplies: string;
  withdrawals: string;
  /** Cash the sold NFC-e left in the drawer: cash received minus change. */
  salesCash: string;
  /** What should be in the drawer now. */
  expectedCash: string;
}

export interface CashSessionDetail extends CashSession {
  movements: CashMovement[];
  sales: CashDaySummary;
  totals: CashSessionTotals;
  /** Counted minus expected, once closed: negative is missing money. */
  difference: string | null;
}

const money = (value: Decimal) => value.toFixed(2);

/** The cash that should be in the drawer: float + cash sales + supplies − withdrawals. */
export function cashTotals(
  openingFloat: string,
  notes: CashDayNote[],
  movements: Pick<CashMovement, 'kind' | 'amount'>[],
): { sales: CashDaySummary; totals: CashSessionTotals } {
  const sales = summarizeCashDay(notes);
  let supplies = new Decimal(0);
  let withdrawals = new Decimal(0);
  for (const m of movements) {
    if (m.kind === 'supply') supplies = supplies.plus(m.amount);
    else withdrawals = withdrawals.plus(m.amount);
  }
  const expected = new Decimal(openingFloat)
    .plus(sales.cashInDrawer)
    .plus(supplies)
    .minus(withdrawals);
  return {
    sales,
    totals: {
      openingFloat: money(new Decimal(openingFloat)),
      supplies: money(supplies),
      withdrawals: money(withdrawals),
      salesCash: money(new Decimal(sales.cashInDrawer)),
      expectedCash: money(expected),
    },
  };
}

/** Counted minus expected; null while the register is open. */
export function cashDifference(session: CashSession): string | null {
  if (session.countedCash === null || session.expectedCash === null)
    return null;
  return money(new Decimal(session.countedCash).minus(session.expectedCash));
}

export interface OpenCashSession {
  companyId: string;
  operatorId: string;
  operatorName: string;
  openingFloat: string;
}

export interface NewCashMovement {
  kind: CashMovementKind;
  amount: string;
  note: string | null;
  userName: string;
}

export interface CloseCashSession {
  countedCash: string;
  expectedCash: string;
  closedByName: string;
  note: string | null;
}

/** The register already open for this person in this company. */
export class CashSessionAlreadyOpenError extends Error {}

export abstract class CashSessionsRepository {
  abstract companyBelongs(
    scope: CashSessionScope,
    companyId: string,
  ): Promise<boolean>;
  /** Throws CashSessionAlreadyOpenError when the person already has one open there. */
  abstract open(
    scope: CashSessionScope,
    input: OpenCashSession,
  ): Promise<CashSession>;
  abstract current(
    scope: CashSessionScope,
    companyId: string,
    operatorId: string,
  ): Promise<CashSession | null>;
  abstract find(
    scope: CashSessionScope,
    companyId: string,
    id: string,
  ): Promise<CashSession | null>;
  /** The latest registers of the company, open ones first. */
  abstract list(
    scope: CashSessionScope,
    companyId: string,
    limit: number,
  ): Promise<CashSession[]>;
  abstract movements(
    scope: CashSessionScope,
    sessionId: string,
  ): Promise<CashMovement[]>;
  /** Null when the register is no longer open. */
  abstract addMovement(
    scope: CashSessionScope,
    sessionId: string,
    movement: NewCashMovement,
  ): Promise<CashMovement | null>;
  /**
   * Ties an NFC-e of the same company to the open register. False when the register is closed
   * or the note is not an NFC-e of that company; a note already tied stays where it is.
   */
  abstract attachNote(
    scope: CashSessionScope,
    session: CashSession,
    nfeDocumentId: string,
  ): Promise<boolean>;
  abstract notes(
    scope: CashSessionScope,
    sessionId: string,
  ): Promise<CashDayNote[]>;
  /** Null when someone closed it first. */
  abstract close(
    scope: CashSessionScope,
    sessionId: string,
    input: CloseCashSession,
  ): Promise<CashSession | null>;
}
