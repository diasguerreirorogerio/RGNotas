import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DEAD_NOTE_STATUSES,
  NOT_INVOICED,
  ProductOrderInvalidError,
  ProductOrdersRepository,
  checkOrderItems,
  type ProductOrder,
  type ProductOrderFields,
  type ProductOrderQuery,
  type ProductOrderScope,
  type ProductOrderStatus,
} from '../domain/product-order';

export interface ProductOrderView {
  id: string;
  companyId: string;
  number: number;
  customer: ProductOrder['customer'];
  items: ProductOrder['items'];
  /** In reais. */
  total: number;
  totalCents: number;
  notes: string | null;
  deliveryDate: string | null;
  status: ProductOrderStatus;
  nfeDocumentId: string | null;
  invoicedAt: string | null;
  salespersonId: string | null;
  salespersonName: string | null;
  paymentTerms: string | null;
  externalRef: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductOrderList {
  items: ProductOrderView[];
  total: number;
}

export function toProductOrderView(order: ProductOrder): ProductOrderView {
  return {
    id: order.id,
    companyId: order.companyId,
    number: order.number,
    customer: order.customer,
    items: order.items,
    total: order.totalCents / 100,
    totalCents: order.totalCents,
    notes: order.notes,
    deliveryDate: order.deliveryDate,
    status: order.status,
    nfeDocumentId: order.nfeDocumentId,
    invoicedAt: order.invoicedAt?.toISOString() ?? null,
    salespersonId: order.salespersonId,
    salespersonName: order.salespersonName,
    paymentTerms: order.paymentTerms,
    externalRef: order.externalRef,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

const notFound = () =>
  new NotFoundException({
    code: 'PRODUCT_ORDER_NOT_FOUND',
    message: 'Order not found',
  });

/** Pedidos de produtos: what a customer ordered, until it becomes an NF-e or a NFC-e. */
@Injectable()
export class ProductOrdersService {
  /** Replaced in tests to fix "now". */
  now: () => Date = () => new Date();

  constructor(private readonly repo: ProductOrdersRepository) {}

  /** Read again to tell a missing order from one in the wrong status. */
  private async refuse(
    scope: ProductOrderScope,
    id: string,
    message: string,
  ): Promise<never> {
    const order = await this.repo.byId(scope, id);
    if (!order) throw notFound();
    if (order.status === 'invoiced')
      throw new ConflictException({
        code: 'PRODUCT_ORDER_ALREADY_INVOICED',
        message: 'The order already became a note',
      });
    throw new ConflictException({ code: 'PRODUCT_ORDER_NOT_OPEN', message });
  }

  private async check(
    scope: ProductOrderScope,
    fields: ProductOrderFields,
  ): Promise<void> {
    if (!(await this.repo.companyBelongs(scope, fields.companyId)))
      throw new NotFoundException({
        code: 'COMPANY_NOT_FOUND',
        message: 'Company not found',
      });
    try {
      checkOrderItems(fields.items);
    } catch (error) {
      if (error instanceof ProductOrderInvalidError)
        throw new BadRequestException({
          code: error.code,
          message: error.message,
        });
      throw error;
    }
  }

  async list(
    scope: ProductOrderScope,
    query: Partial<ProductOrderQuery>,
  ): Promise<ProductOrderList> {
    const result = await this.repo.list(scope, {
      status: query.status,
      companyId: query.companyId,
      salespersonId: query.salespersonId,
      limit: Math.min(Math.max(query.limit ?? 50, 1), 100),
      offset: Math.max(query.offset ?? 0, 0),
    });
    return {
      items: result.items.map(toProductOrderView),
      total: result.total,
    };
  }

  async get(scope: ProductOrderScope, id: string): Promise<ProductOrderView> {
    const order = await this.repo.byId(scope, id);
    if (!order) throw notFound();
    return toProductOrderView(order);
  }

  async findByExternalRef(
    scope: ProductOrderScope,
    externalRef: string,
  ): Promise<ProductOrderView | null> {
    const order = await this.repo.byExternalRef(scope, externalRef);
    return order && toProductOrderView(order);
  }

  async create(
    scope: ProductOrderScope,
    fields: ProductOrderFields,
  ): Promise<ProductOrderView> {
    await this.check(scope, fields);
    return toProductOrderView(await this.repo.create(scope, fields));
  }

  /** Only an open order is edited: an accepted one is reopened first. */
  async update(
    scope: ProductOrderScope,
    id: string,
    fields: ProductOrderFields,
  ): Promise<ProductOrderView> {
    await this.check(scope, fields);
    const order = await this.repo.update(scope, id, fields, ['open']);
    if (!order)
      return this.refuse(scope, id, 'Only an open order can be edited');
    return toProductOrderView(order);
  }

  async setStatus(
    scope: ProductOrderScope,
    id: string,
    status: Exclude<ProductOrderStatus, 'invoiced'>,
  ): Promise<ProductOrderView> {
    const order = await this.repo.setStatus(scope, id, status, NOT_INVOICED);
    if (!order) return this.refuse(scope, id, 'The order cannot change');
    return toProductOrderView(order);
  }

  async remove(scope: ProductOrderScope, id: string): Promise<void> {
    if (!(await this.repo.delete(scope, id, NOT_INVOICED)))
      await this.refuse(scope, id, 'The order cannot be deleted');
  }

  /**
   * The NF-e or NFC-e issued from the order. It must be of the same workspace, environment and
   * company, and still alive; linking the same note again is a no-op.
   */
  async linkNote(
    scope: ProductOrderScope,
    id: string,
    documentId: string,
  ): Promise<ProductOrderView> {
    const order = await this.repo.byId(scope, id);
    if (!order) throw notFound();
    if (order.status === 'invoiced') {
      if (order.nfeDocumentId === documentId) return toProductOrderView(order);
      throw new ConflictException({
        code: 'PRODUCT_ORDER_ALREADY_INVOICED',
        message: 'The order already became another note',
      });
    }
    const note = await this.repo.note(scope, documentId);
    if (!note || note.companyId !== order.companyId)
      throw new BadRequestException({
        code: 'PRODUCT_ORDER_NOTE_MISMATCH',
        message: 'The note is not of the company of the order',
      });
    if (DEAD_NOTE_STATUSES.includes(note.status))
      throw new BadRequestException({
        code: 'PRODUCT_ORDER_NOTE_NOT_ISSUED',
        message: 'The note was rejected, denied or cancelled',
      });
    const linked = await this.repo.markInvoiced(
      scope,
      id,
      documentId,
      this.now(),
    );
    if (!linked) return this.linkNote(scope, id, documentId);
    return toProductOrderView(linked);
  }
}
