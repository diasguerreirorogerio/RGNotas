import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  SalespeopleRepository,
  SalespersonEmailInUseError,
  commissionReport,
  monthRange,
  type CommissionLine,
  type Salesperson,
  type SalespersonInput,
  type SalespersonScope,
} from '../domain/salesperson';

function notFound(): NotFoundException {
  return new NotFoundException({
    code: 'SALESPERSON_NOT_FOUND',
    message: 'Vendedor não encontrado',
  });
}

function saveError(error: unknown): never {
  if (error instanceof SalespersonEmailInUseError)
    throw new ConflictException({
      code: 'SALESPERSON_EMAIL_IN_USE',
      message: 'Outro vendedor desta empresa já usa este e-mail',
    });
  throw error;
}

/** Vendedor e comissão: the salespeople of a company and what each sold in a month. */
@Injectable()
export class SalespeopleService {
  constructor(private readonly salespeople: SalespeopleRepository) {}

  list(scope: SalespersonScope): Promise<Salesperson[]> {
    return this.salespeople.list(scope);
  }

  create(
    scope: SalespersonScope,
    input: SalespersonInput,
  ): Promise<Salesperson> {
    return this.salespeople.create(scope, input).catch(saveError);
  }

  async update(
    scope: SalespersonScope,
    id: string,
    input: SalespersonInput,
  ): Promise<Salesperson> {
    const updated = await this.salespeople
      .update(scope, id, input)
      .catch(saveError);
    if (!updated) throw notFound();
    return updated;
  }

  /** Links a sale to an active salesperson; a note already linked keeps its first salesperson. */
  async link(
    scope: SalespersonScope,
    salespersonId: string,
    nfeDocumentId: string,
  ): Promise<void> {
    if (!(await this.salespeople.link(scope, salespersonId, nfeDocumentId)))
      throw new NotFoundException({
        code: 'SALESPERSON_SALE_NOT_FOUND',
        message: 'Vendedor ativo ou nota desta empresa não encontrados',
      });
  }

  /** One line per salesperson for the month (`YYYY-MM`, São Paulo time). */
  async commissions(
    scope: SalespersonScope,
    month: string,
  ): Promise<{ month: string; lines: CommissionLine[] }> {
    const range = monthRange(month);
    if (!range)
      throw new BadRequestException({
        code: 'SALESPERSON_MONTH_INVALID',
        message: 'Informe o mês como AAAA-MM',
      });
    const [people, sales] = await Promise.all([
      this.salespeople.list(scope),
      this.salespeople.sales(scope, range.from, range.to),
    ]);
    return { month, lines: commissionReport(people, sales) };
  }
}
