import { Injectable, NotFoundException } from '@nestjs/common';
import { todayInSaoPaulo } from '@/modules/invoice-schedule/domain/recurrence';
import {
  StoreCreditRepository,
  type StoreCreditAccount,
  type StoreCreditDebt,
  type StoreCreditScope,
} from '../domain/store-credit';

const notFound = () =>
  new NotFoundException({
    code: 'CUSTOMER_NOT_FOUND',
    message: 'Customer not found: save the customer first',
  });

/** Fiado no balcão: the limit of each saved customer and the store-credit sales still open. */
@Injectable()
export class StoreCreditService {
  /** Replaced in tests to fix "today". */
  now: () => Date = () => new Date();

  constructor(private readonly repo: StoreCreditRepository) {}

  private today(): string {
    return todayInSaoPaulo(this.now());
  }

  accounts(scope: StoreCreditScope): Promise<StoreCreditAccount[]> {
    return this.repo.accounts(scope, this.today());
  }

  async account(
    scope: StoreCreditScope,
    taxId: string,
  ): Promise<StoreCreditAccount & { debts: StoreCreditDebt[] }> {
    const account = await this.repo.account(scope, taxId, this.today());
    if (!account) throw notFound();
    return { ...account, debts: await this.repo.debts(scope, taxId) };
  }

  async setTerms(
    scope: StoreCreditScope,
    taxId: string,
    limitCents: number | null,
    days: number | null,
  ): Promise<StoreCreditAccount> {
    if (!(await this.repo.setTerms(scope, taxId, limitCents, days)))
      throw notFound();
    const account = await this.repo.account(scope, taxId, this.today());
    if (!account) throw notFound();
    return account;
  }
}
