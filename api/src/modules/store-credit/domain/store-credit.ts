import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

export interface StoreCreditScope {
  tenantId: string;
  environment: ExecutionEnvironment;
}

/** One sale on credit still to receive. */
export interface StoreCreditDebt {
  receivableId: string;
  documentType: 'nfe' | 'nfce';
  documentId: string;
  documentNumber: string | null;
  amountCents: number;
  /** YYYY-MM-DD. */
  dueDate: string;
  createdAt: Date;
}

/** A saved customer's fiado: the limit, the days to pay and what is open. */
export interface StoreCreditAccount {
  taxId: string;
  name: string;
  /** Null = no fiado for this customer. */
  limitCents: number | null;
  /** Days to pay a sale; null = 30. */
  days: number | null;
  openCents: number;
  overdueCents: number;
  /** What can still be sold on credit; null when there is no limit. Never below zero. */
  availableCents: number | null;
}

export const MAX_CREDIT_LIMIT_CENTS = 100_000_000;

export function availableCents(
  limitCents: number | null,
  openCents: number,
): number | null {
  return limitCents === null ? null : Math.max(0, limitCents - openCents);
}

/** Whether a sale of `cents` fits the account (no limit set = no fiado at all). */
export function fitsCredit(
  account: Pick<StoreCreditAccount, 'limitCents' | 'openCents'>,
  cents: number,
): boolean {
  if (account.limitCents === null) return false;
  return account.openCents + cents <= account.limitCents;
}

export abstract class StoreCreditRepository {
  /** The customer's account; null when the customer was never saved. */
  abstract account(
    scope: StoreCreditScope,
    taxId: string,
    today: string,
  ): Promise<StoreCreditAccount | null>;
  /** Customers with a limit or with something open, the largest debt first. */
  abstract accounts(
    scope: StoreCreditScope,
    today: string,
  ): Promise<StoreCreditAccount[]>;
  abstract debts(
    scope: StoreCreditScope,
    taxId: string,
  ): Promise<StoreCreditDebt[]>;
  /** False when the customer was never saved. */
  abstract setTerms(
    scope: StoreCreditScope,
    taxId: string,
    limitCents: number | null,
    days: number | null,
  ): Promise<boolean>;
}
