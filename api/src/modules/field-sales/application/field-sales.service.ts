import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AuthContext } from '@/modules/auth/auth-context';
import { AuthUserService } from '@/modules/auth/application/auth-user.service';
import { CompanyService } from '@/modules/company/application/company.service';
import {
  PriceRulesRepository,
  type PriceRule,
} from '@/modules/price-rules/domain/price-rule';
import {
  ProductOrdersService,
  type ProductOrderList,
  type ProductOrderView,
} from '@/modules/product-orders/application/product-orders.service';
import type { ProductOrderCustomer } from '@/modules/product-orders/domain/product-order';
import { SalespeopleService } from '@/modules/salespeople/application/salespeople.service';
import {
  monthRange,
  type CommissionLine,
  type Salesperson,
} from '@/modules/salespeople/domain/salesperson';
import {
  FieldSalesRepository,
  MAX_PHOTO_BYTES,
  orderDay,
  orderScope,
  photoMime,
  resolveLines,
  visitDateAccepted,
  type CatalogProduct,
  type CustomerAssignment,
  type CustomerInput,
  type FieldCustomer,
  type FieldSalesScope,
  type SalesCompany,
  type TeamActivity,
  type Visit,
} from '../domain/field-sales';

/** Who is using the sales app: the salesperson, or a manager (who may look through one's eyes). */
export interface SalesActor {
  scope: FieldSalesScope;
  manager: boolean;
  salesperson: Salesperson | null;
}

export interface SalesOrderInput {
  externalRef: string;
  customer: ProductOrderCustomer;
  items: Array<{
    productId: string;
    quantity: number;
    unitPrice: number;
    discount: number;
  }>;
  paymentTerms: string | null;
  notes: string | null;
  deliveryDate: string | null;
  takenAt: Date | null;
}

export interface SalesSnapshot {
  manager: boolean;
  salesperson: {
    id: string;
    name: string;
    maxDiscountPercent: number | null;
    monthlyGoalCents: number | null;
  } | null;
  /** Only for a manager: the others see themselves alone. */
  salespeople: Array<{ id: string; name: string }>;
  products: CatalogProduct[];
  priceRules: PriceRule[];
  customers: FieldCustomer[];
  /** The month so far, São Paulo time. */
  month: {
    month: string;
    orders: number;
    soldCents: number;
    notesCents: number;
    commissionCents: number;
  } | null;
  visits: Visit[];
}

export interface TeamLine
  extends CommissionLine, Omit<TeamActivity, 'salespersonId'> {
  memberEmail: string | null;
  maxDiscountPercent: string | null;
  monthlyGoalCents: number | null;
}

const cents = (amount: string) => Math.round(Number(amount) * 100);
const DAY_MS = 86_400_000;

/** Força de venda: what the sales app (RG Vendas) reads and writes, each salesperson to their own. */
@Injectable()
export class FieldSalesService {
  /** Replaced in tests to fix "now". */
  now: () => Date = () => new Date();

  constructor(
    private readonly repo: FieldSalesRepository,
    private readonly salespeople: SalespeopleService,
    private readonly orders: ProductOrdersService,
    private readonly rules: PriceRulesRepository,
    private readonly companyService: CompanyService,
    private readonly users: AuthUserService,
  ) {}

  private today(): string {
    return orderDay(null, this.now());
  }

  private isManager(auth: AuthContext): boolean {
    return auth.permissions.includes('field_sales.manage');
  }

  private async email(auth: AuthContext): Promise<string> {
    return (
      (await this.users.findById(auth.authUserId))?.email.toLowerCase() ?? ''
    );
  }

  async companies(
    auth: AuthContext,
    scope: Omit<FieldSalesScope, 'companyId'>,
  ): Promise<{ manager: boolean; companies: SalesCompany[] }> {
    const manager = this.isManager(auth);
    return {
      manager,
      companies: await this.repo.companies(
        scope,
        manager ? null : await this.email(auth),
      ),
    };
  }

  /**
   * A member who only sells is always the salesperson with their e-mail, whatever they ask for. A
   * manager picks one, or none.
   */
  async actor(
    auth: AuthContext,
    scope: FieldSalesScope,
    salespersonId?: string,
  ): Promise<SalesActor> {
    await this.companyService.findById(
      scope.companyId,
      scope.tenantId,
      scope.environment,
    );
    const people = await this.salespeople.list(scope);
    if (this.isManager(auth)) {
      const salesperson = salespersonId
        ? people.find((p) => p.id === salespersonId && p.active)
        : null;
      if (salesperson === undefined)
        throw new NotFoundException({
          code: 'SALESPERSON_NOT_FOUND',
          message: 'Vendedor não encontrado',
        });
      return { scope, manager: true, salesperson };
    }
    const email = await this.email(auth);
    const salesperson = people.find(
      (p) => p.active && email && p.memberEmail === email,
    );
    if (!salesperson)
      throw new ForbiddenException({
        code: 'FIELD_SALES_NOT_LINKED',
        message: 'Seu e-mail não está ligado a um vendedor desta empresa',
      });
    return { scope, manager: false, salesperson };
  }

  async snapshot(actor: SalesActor): Promise<SalesSnapshot> {
    const { scope, salesperson } = actor;
    const now = this.now();
    const today = this.today();
    const month = today.slice(0, 7);
    const range = monthRange(month)!;
    const [products, priceRules, customers, people, activity, report, visits] =
      await Promise.all([
        this.repo.products(scope),
        this.rules.list(scope),
        this.repo.customers(
          scope,
          today,
          actor.manager ? null : (salesperson?.id ?? null),
        ),
        actor.manager
          ? this.salespeople.list(scope)
          : Promise.resolve<Salesperson[]>([]),
        salesperson
          ? this.repo.activity(scope, range.from, range.to)
          : Promise.resolve<TeamActivity[]>([]),
        salesperson ? this.salespeople.commissions(scope, month) : null,
        salesperson
          ? this.repo.visits(
              scope,
              new Date(now.getTime() - 60 * DAY_MS),
              new Date(now.getTime() + DAY_MS),
              salesperson.id,
            )
          : [],
      ]);
    const mine = activity.find((a) => a.salespersonId === salesperson?.id);
    const line = report?.lines.find((l) => l.salespersonId === salesperson?.id);
    return {
      manager: actor.manager,
      salesperson: salesperson && {
        id: salesperson.id,
        name: salesperson.name,
        // A manager is not held to the limit.
        maxDiscountPercent:
          actor.manager || salesperson.maxDiscountPercent === null
            ? null
            : Number(salesperson.maxDiscountPercent),
        monthlyGoalCents: salesperson.monthlyGoalCents,
      },
      salespeople: people
        .filter((p) => p.active)
        .map(({ id, name }) => ({ id, name })),
      products,
      priceRules,
      customers,
      month: salesperson && {
        month,
        orders: mine?.orders ?? 0,
        soldCents: mine?.soldCents ?? 0,
        notesCents: cents(line?.total ?? '0'),
        commissionCents: cents(line?.commission ?? '0'),
      },
      visits,
    };
  }

  listOrders(
    actor: SalesActor,
    page: { limit?: number; offset?: number },
  ): Promise<ProductOrderList> {
    return this.orders.list(orderScope(actor.scope), {
      companyId: actor.scope.companyId,
      salespersonId: actor.manager ? undefined : actor.salesperson!.id,
      ...page,
    });
  }

  /** A customer of another salesperson is not sold to, nor changed, by this one. */
  private async refuseOthersCustomer(
    actor: SalesActor,
    taxId: string | null,
  ): Promise<CustomerAssignment | null> {
    if (!taxId) return null;
    const assignment = await this.repo.assignment(actor.scope, taxId);
    if (
      !actor.manager &&
      assignment &&
      assignment.salespersonId !== actor.salesperson!.id
    )
      throw this.ofAnother();
    return assignment;
  }

  private ofAnother() {
    return new ConflictException({
      code: 'FIELD_SALES_CUSTOMER_OF_ANOTHER',
      message: 'Este cliente é atendido por outro vendedor',
    });
  }

  /** To change the record or take the customer, they must not be someone else's in another company. */
  private async refuseUnreachable(
    actor: SalesActor,
    taxId: string,
  ): Promise<CustomerAssignment | null> {
    const assignment = await this.refuseOthersCustomer(actor, taxId);
    if (
      !actor.manager &&
      !assignment &&
      (await this.repo.heldElsewhere(actor.scope, taxId, actor.salesperson!.id))
    )
      throw this.ofAnother();
    return assignment;
  }

  private async orderFields(actor: SalesActor, input: SalesOrderInput) {
    await this.refuseOthersCustomer(actor, input.customer.taxId);
    const [products, rules] = await Promise.all([
      this.repo.products(actor.scope),
      this.rules.list(actor.scope),
    ]);
    const limit =
      actor.manager || !actor.salesperson?.maxDiscountPercent
        ? null
        : Number(actor.salesperson.maxDiscountPercent);
    const items = resolveLines(
      input.items,
      new Map(products.map((p) => [p.id, p])),
      new Map(rules.map((r) => [r.productId, r])),
      orderDay(input.takenAt, this.now()),
      limit,
    );
    if (!Array.isArray(items))
      throw new UnprocessableEntityException({
        code: items.code,
        message:
          items.code === 'FIELD_SALES_DISCOUNT_ABOVE_LIMIT'
            ? `Desconto acima do seu limite de ${limit}% em ${items.description}. O mínimo é R$ ${(items.minimumCents / 100).toFixed(2).replace('.', ',')}.`
            : `${items.description} não pode ser vendido: falta preço ou NCM no cadastro.`,
      });
    return {
      companyId: actor.scope.companyId,
      customer: input.customer,
      items,
      notes: input.notes,
      deliveryDate: input.deliveryDate,
      paymentTerms: input.paymentTerms,
    };
  }

  /** The same reference twice is the same order: the app may send again without knowing the answer. */
  async createOrder(
    actor: SalesActor,
    input: SalesOrderInput,
  ): Promise<ProductOrderView> {
    const scope = orderScope(actor.scope);
    const same = (order: ProductOrderView) => {
      if (
        order.companyId !== actor.scope.companyId ||
        (!actor.manager && order.salespersonId !== actor.salesperson!.id)
      )
        throw new ConflictException({
          code: 'FIELD_SALES_REFERENCE_IN_USE',
          message: 'Esta referência já é de outro pedido',
        });
      return order;
    };
    const saved = await this.orders.findByExternalRef(scope, input.externalRef);
    if (saved) return same(saved);
    return same(
      await this.orders.create(scope, {
        ...(await this.orderFields(actor, input)),
        salespersonId: actor.salesperson?.id ?? null,
        externalRef: input.externalRef,
      }),
    );
  }

  async updateOrder(
    actor: SalesActor,
    id: string,
    input: SalesOrderInput,
  ): Promise<ProductOrderView> {
    const scope = orderScope(actor.scope);
    const order = await this.orders.get(scope, id);
    if (
      order.companyId !== actor.scope.companyId ||
      (!actor.manager && order.salespersonId !== actor.salesperson!.id)
    )
      throw new NotFoundException({
        code: 'PRODUCT_ORDER_NOT_FOUND',
        message: 'Order not found',
      });
    return this.orders.update(scope, id, await this.orderFields(actor, input));
  }

  /** A customer the salesperson brings is theirs. */
  async saveCustomer(actor: SalesActor, input: CustomerInput): Promise<void> {
    const assignment = await this.refuseUnreachable(actor, input.taxId);
    const created = await this.repo.saveCustomer(actor.scope, input);
    if (created && !assignment && actor.salesperson)
      await this.repo.assign(
        actor.scope,
        input.taxId,
        { salespersonId: actor.salesperson.id, weekdays: 0, position: 0 },
        true,
      );
  }

  /** The visit days; a customer with no salesperson becomes this one's. */
  async setRoute(
    actor: SalesActor,
    taxId: string,
    route: { weekdays: number; position: number },
  ): Promise<void> {
    if (!actor.salesperson)
      throw new BadRequestException({
        code: 'FIELD_SALES_SALESPERSON_REQUIRED',
        message: 'Escolha o vendedor',
      });
    await this.refuseUnreachable(actor, taxId);
    const input = { salespersonId: actor.salesperson.id, ...route };
    if (actor.manager) return this.assign(actor.scope, taxId, input);
    if (await this.repo.assign(actor.scope, taxId, input, true)) return;
    // Someone else took the customer in between, or it is not saved.
    await this.refuseOthersCustomer(actor, taxId);
    throw this.noCustomer();
  }

  async assign(
    scope: FieldSalesScope,
    taxId: string,
    input: CustomerAssignment,
  ): Promise<void> {
    if (!(await this.repo.assign(scope, taxId, input))) throw this.noCustomer();
  }

  private noCustomer() {
    return new NotFoundException({
      code: 'CUSTOMER_NOT_FOUND',
      message: 'Cliente ou vendedor não encontrado',
    });
  }

  async saveVisit(
    actor: SalesActor,
    visit: Omit<Visit, 'salespersonId'>,
  ): Promise<void> {
    if (!actor.salesperson)
      throw new BadRequestException({
        code: 'FIELD_SALES_SALESPERSON_REQUIRED',
        message: 'Escolha o vendedor',
      });
    if (!visitDateAccepted(visit.visitedAt, this.now()))
      throw new BadRequestException({
        code: 'FIELD_SALES_VISIT_DATE_INVALID',
        message: 'A data da visita está fora do prazo de 60 dias',
      });
    await this.refuseOthersCustomer(actor, visit.customerTaxId);
    await this.repo.saveVisit(actor.scope, {
      ...visit,
      salespersonId: actor.salesperson.id,
    });
  }

  /** Painel da equipe: one line per salesperson for the month, who sold most first. */
  async team(
    scope: FieldSalesScope,
    month: string,
  ): Promise<{ month: string; lines: TeamLine[]; visits: Visit[] }> {
    const report = await this.salespeople.commissions(scope, month);
    const range = monthRange(month)!;
    const [people, activity, visits] = await Promise.all([
      this.salespeople.list(scope),
      this.repo.activity(scope, range.from, range.to),
      this.repo.visits(scope, range.from, range.to, null),
    ]);
    const byId = new Map(report.lines.map((l) => [l.salespersonId, l]));
    const did = new Map(activity.map((a) => [a.salespersonId, a]));
    const lines = people
      .filter((p) => p.active || byId.has(p.id) || did.get(p.id)?.orders)
      .map((p): TeamLine => {
        const a = did.get(p.id);
        return {
          salespersonId: p.id,
          name: p.name,
          commissionPercent: p.commissionPercent,
          active: p.active,
          notes: byId.get(p.id)?.notes ?? 0,
          total: byId.get(p.id)?.total ?? '0.00',
          commission: byId.get(p.id)?.commission ?? '0.00',
          orders: a?.orders ?? 0,
          soldCents: a?.soldCents ?? 0,
          visits: a?.visits ?? 0,
          customers: a?.customers ?? 0,
          memberEmail: p.memberEmail,
          maxDiscountPercent: p.maxDiscountPercent,
          monthlyGoalCents: p.monthlyGoalCents,
        };
      })
      .sort(
        (a, b) => b.soldCents - a.soldCents || a.name.localeCompare(b.name),
      );
    return { month, lines, visits };
  }

  portfolio(scope: FieldSalesScope): Promise<FieldCustomer[]> {
    return this.repo.customers(scope, this.today(), null);
  }

  products(scope: FieldSalesScope): Promise<CatalogProduct[]> {
    return this.repo.products(scope);
  }

  async photo(scope: FieldSalesScope, productId: string) {
    const photo = await this.repo.photo(scope, productId);
    if (!photo)
      throw new NotFoundException({
        code: 'PRODUCT_PHOTO_NOT_FOUND',
        message: 'Produto sem foto',
      });
    return photo;
  }

  async savePhoto(
    scope: FieldSalesScope,
    productId: string,
    content: Buffer,
  ): Promise<{ version: string }> {
    const mime = photoMime(content);
    if (!mime || content.length > MAX_PHOTO_BYTES)
      throw new UnprocessableEntityException({
        code: 'PRODUCT_PHOTO_INVALID',
        message: `Envie uma imagem JPEG, PNG ou WebP de até ${MAX_PHOTO_BYTES / 1000} KB`,
      });
    const version = createHash('sha256')
      .update(content)
      .digest('hex')
      .slice(0, 16);
    if (
      !(await this.repo.savePhoto(scope, productId, { mime, content, version }))
    )
      throw new NotFoundException({
        code: 'PRICE_RULE_PRODUCT_NOT_FOUND',
        message: 'Produto não encontrado',
      });
    return { version };
  }

  removePhoto(scope: FieldSalesScope, productId: string): Promise<void> {
    return this.repo.removePhoto(scope, productId);
  }
}
