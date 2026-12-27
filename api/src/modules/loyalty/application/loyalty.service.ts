import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LoyaltyRepository,
  VOID_NOTE_STATUSES,
  cashbackOf,
  normalizeTaxId,
  type LoyaltyCustomer,
  type LoyaltyNote,
  type LoyaltyProgram,
  type LoyaltyScope,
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
}
