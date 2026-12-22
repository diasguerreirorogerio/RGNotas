import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

/** aberto, aceito, recusado, faturado. */
export type ProductOrderStatus = 'open' | 'accepted' | 'declined' | 'invoiced';

export const PRODUCT_ORDER_STATUSES: readonly ProductOrderStatus[] = [
  'open',
  'accepted',
  'declined',
  'invoiced',
];

export const MAX_ORDER_ITEMS = 100;

/** The customer as the NF-e recipient takes it; on a NFC-e only the name, document and e-mail go. */
export interface ProductOrderCustomer {
  name: string;
  /** CPF or CNPJ, digits only. */
  taxId: string | null;
  email: string | null;
  phone: string | null;
  street: string | null;
  number: string | null;
  district: string | null;
  zip: string | null;
  /** IBGE code of the city. */
  cityCode: string | null;
  city: string | null;
  state: string | null;
}

/** One line as the note's item takes it. */
export interface ProductOrderItem {
  /** The saved product it came from, when it came from one. */
  productId: string | null;
  code: string;
  gtin: string | null;
  description: string;
  ncm: string;
  cfop: string;
  unit: string;
  quantity: number;
  /** Price of one unit, in reais. */
  unitPrice: number;
  /** Discount on the line, in reais. */
  discount: number;
}

export interface ProductOrder {
  id: string;
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
  /** 1, 2, 3... per workspace and environment. */
  number: number;
  customer: ProductOrderCustomer;
  items: ProductOrderItem[];
  totalCents: number;
  notes: string | null;
  /** YYYY-MM-DD; null = no date set. */
  deliveryDate: string | null;
  status: ProductOrderStatus;
  nfeDocumentId: string | null;
  invoicedAt: Date | null;
  /** Who sold it, when it came from the sales team; the note it becomes counts for their commission. */
  salespersonId: string | null;
  salespersonName: string | null;
  /** How the customer pays, as agreed ("Boleto 30/60 dias"). */
  paymentTerms: string | null;
  /** The sender's own reference: the same one twice is the same order. */
  externalRef: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductOrderFields {
  companyId: string;
  customer: ProductOrderCustomer;
  items: ProductOrderItem[];
  notes: string | null;
  deliveryDate: string | null;
  /** The sales team's fields; left out (panel), an edit keeps what the order has. */
  salespersonId?: string | null;
  paymentTerms?: string | null;
  /** Only read when the order is created. */
  externalRef?: string | null;
}

export interface ProductOrderQuery {
  status?: ProductOrderStatus;
  companyId?: string;
  salespersonId?: string;
  limit: number;
  offset: number;
}

export interface ProductOrderScope {
  tenantId: string;
  environment: ExecutionEnvironment;
}

/** The note an order turned into, as far as the link needs it. */
export interface LinkableNote {
  companyId: string;
  status: string;
}

/** Statuses an order can be edited, accepted, declined or deleted from: anything not yet billed. */
export const NOT_INVOICED: readonly ProductOrderStatus[] = [
  'open',
  'accepted',
  'declined',
];

/** Notes that never existed at the SEFAZ, or were undone: they do not bill an order. */
export const DEAD_NOTE_STATUSES = [
  'rejected',
  'denied',
  'cancelled',
  'discarded',
];

const cents = (value: number) => Math.round(value * 100);

/** What the line is worth: quantity × unit price, less the discount, in cents (never below zero). */
export function itemTotalCents(item: ProductOrderItem): number {
  return Math.max(
    0,
    Math.round(item.quantity * item.unitPrice * 100) - cents(item.discount),
  );
}

export function orderTotalCents(items: readonly ProductOrderItem[]): number {
  return items.reduce((sum, item) => sum + itemTotalCents(item), 0);
}

export class ProductOrderInvalidError extends Error {
  readonly code = 'PRODUCT_ORDER_INVALID';
}

/** What the DTO cannot check alone: at least one line, and no discount above the line. */
export function checkOrderItems(items: readonly ProductOrderItem[]): void {
  if (items.length === 0)
    throw new ProductOrderInvalidError('An order needs at least one product');
  if (items.length > MAX_ORDER_ITEMS)
    throw new ProductOrderInvalidError(
      `An order has up to ${MAX_ORDER_ITEMS} products`,
    );
  items.forEach((item, index) => {
    if (cents(item.discount) > Math.round(item.quantity * item.unitPrice * 100))
      throw new ProductOrderInvalidError(
        `The discount of line ${index + 1} is larger than the line`,
      );
  });
}

export abstract class ProductOrdersRepository {
  /** The company is of the workspace and of the environment (companies are per environment). */
  abstract companyBelongs(
    scope: ProductOrderScope,
    companyId: string,
  ): Promise<boolean>;
  abstract create(
    scope: ProductOrderScope,
    fields: ProductOrderFields,
  ): Promise<ProductOrder>;
  /** The order created with this reference, if any. */
  abstract byExternalRef(
    scope: ProductOrderScope,
    externalRef: string,
  ): Promise<ProductOrder | null>;
  abstract byId(
    scope: ProductOrderScope,
    id: string,
  ): Promise<ProductOrder | null>;
  abstract list(
    scope: ProductOrderScope,
    query: ProductOrderQuery,
  ): Promise<{ items: ProductOrder[]; total: number }>;
  /** Only while the status is one of `from`; null when it was not. */
  abstract update(
    scope: ProductOrderScope,
    id: string,
    fields: ProductOrderFields,
    from: readonly ProductOrderStatus[],
  ): Promise<ProductOrder | null>;
  abstract setStatus(
    scope: ProductOrderScope,
    id: string,
    status: Exclude<ProductOrderStatus, 'invoiced'>,
    from: readonly ProductOrderStatus[],
  ): Promise<ProductOrder | null>;
  abstract markInvoiced(
    scope: ProductOrderScope,
    id: string,
    nfeDocumentId: string,
    at: Date,
  ): Promise<ProductOrder | null>;
  abstract delete(
    scope: ProductOrderScope,
    id: string,
    from: readonly ProductOrderStatus[],
  ): Promise<boolean>;
  abstract note(
    scope: ProductOrderScope,
    nfeDocumentId: string,
  ): Promise<LinkableNote | null>;
}
