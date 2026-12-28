import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ADJUST_MAX_CENTS,
  LoyaltyRepository,
  VOID_NOTE_STATUSES,
  monthPeriod,
  cashbackOf,
  normalizeTaxId,
  type LoyaltyCustomer,
  type LoyaltyNote,
  type LoyaltyProgram,
  type LoyaltyScope,
  type LoyaltySummary,
} from '../domain/loyalty';

const noteNotFound = () =>
  new NotFoundException({
    code: 'LOYALTY_NOTE_NOT_FOUND',
    message: 'Nota desta empresa não encontrada',
  });

const isVoid = (note: LoyaltyNote) =>
  (VOID_NOTE_STATUSES as readonly string[]).includes(note.status);

/** Cashback de fidelidade: the rule of the company, the balance of each customer, earning and using it on sales. */
@Injectable()
export class LoyaltyService {
  constructor(private readonly loyalty: LoyaltyRepository) {}

  program(scope: LoyaltyScope): Promise<LoyaltyProgram> {
    return this.loyalty.program(scope);
  }

  saveProgram(
    scope: LoyaltyScope,
    input: { active: boolean; cashbackPercent: string },
  ): Promise<LoyaltyProgram> {
    return this.loyalty.saveProgram(scope, input);
  }

  async customer(
    scope: LoyaltyScope,
    rawTaxId: string,
  ): Promise<LoyaltyCustomer & { program: LoyaltyProgram }> {
    const taxId = normalizeTaxId(rawTaxId);
    if (!taxId)
      throw new BadRequestException({
        code: 'LOYALTY_TAX_ID_INVALID',
        message: 'Informe um CPF ou CNPJ válido',
      });
    const [program, customer] = await Promise.all([
      this.loyalty.program(scope),
      this.loyalty.customer(scope, taxId),
    ]);
    return { ...customer, program };
  }

  /**
   * The cashback of an identified sale, once per note. With the program off, a note without CPF/CNPJ or a note
   * that did not happen, nothing is earned (and it is not an error: the counter calls this after every sale).
   */
  async earn(
    scope: LoyaltyScope,
    nfeDocumentId: string,
  ): Promise<{ earnedCents: number }> {
    const note = await this.loyalty.note(scope, nfeDocumentId);
    if (!note) throw noteNotFound();
    const program = await this.loyalty.program(scope);
    if (!program.active || !note.taxId || isVoid(note))
      return { earnedCents: 0 };
    const amount = cashbackOf(note.totalCents, program.cashbackPercent);
    return { earnedCents: await this.loyalty.earn(scope, note, amount) };
  }

  /** Uses balance on a sale that already carries it as a discount: never more than the note's discount nor the balance. */
  async redeem(
    scope: LoyaltyScope,
    nfeDocumentId: string,
    amountCents: number,
  ): Promise<{ balanceCents: number }> {
    const note = await this.loyalty.note(scope, nfeDocumentId);
    if (!note) throw noteNotFound();
    if (!note.taxId)
      throw new BadRequestException({
        code: 'LOYALTY_NOTE_WITHOUT_CUSTOMER',
        message: 'A nota não tem CPF ou CNPJ do cliente',
      });
    if (amountCents > note.discountCents)
      throw new BadRequestException({
        code: 'LOYALTY_OVER_DISCOUNT',
        message: 'O valor usado passa do desconto da nota',
      });
    const program = await this.loyalty.program(scope);
    if (!program.active)
      throw new ConflictException({
        code: 'LOYALTY_INACTIVE',
        message: 'O cashback está desligado nesta empresa',
      });
    const result = await this.loyalty.redeem(
      scope,
      { ...note, taxId: note.taxId },
      amountCents,
    );
    if (!result.ok)
      throw new ConflictException({
        code: 'LOYALTY_INSUFFICIENT',
        message: 'Saldo de cashback insuficiente',
      });
    return { balanceCents: result.balanceCents };
  }

  /** A manual credit or debit with a reason (a gift, a correction). A debit never leaves the balance negative. */
  async adjust(
    scope: LoyaltyScope,
    rawTaxId: string,
    amountCents: number,
    rawDescription: string,
  ): Promise<{ balanceCents: number }> {
    const taxId = normalizeTaxId(rawTaxId);
    if (!taxId)
      throw new BadRequestException({
        code: 'LOYALTY_TAX_ID_INVALID',
        message: 'Informe um CPF ou CNPJ válido',
      });
    const description = rawDescription.trim();
    if (
      !Number.isInteger(amountCents) ||
      amountCents === 0 ||
      Math.abs(amountCents) > ADJUST_MAX_CENTS ||
      description.length < 3
    )
      throw new BadRequestException({
        code: 'LOYALTY_ADJUST_INVALID',
        message:
          'Informe um valor diferente de zero, de até R$ 10.000,00, e o motivo do ajuste',
      });
    const result = await this.loyalty.adjust(
      scope,
      taxId,
      amountCents,
      description.slice(0, 200),
    );
    if (!result.ok)
      throw new ConflictException({
        code: 'LOYALTY_INSUFFICIENT',
        message: 'Saldo de cashback insuficiente',
      });
    return { balanceCents: result.balanceCents };
  }

  /** Open balance today and what moved in the month (`YYYY-MM`). */
  async summary(scope: LoyaltyScope, month: string): Promise<LoyaltySummary> {
    const period = monthPeriod(month);
    if (!period)
      throw new BadRequestException({
        code: 'LOYALTY_MONTH_INVALID',
        message: 'Informe o mês no formato AAAA-MM',
      });
    return this.loyalty.summary(scope, period);
  }
}
