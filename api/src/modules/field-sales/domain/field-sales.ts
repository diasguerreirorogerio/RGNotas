import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import type {
  ProductOrderItem,
  ProductOrderScope,
} from '@/modules/product-orders/domain/product-order';
import type { PriceRule } from '@/modules/price-rules/domain/price-rule';
import type { CustomerAddress } from '@/modules/invoice/domain/customer-directory';

/** One company of the workspace, in the environment in use. */
export interface FieldSalesScope {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
}

export const orderScope = (scope: FieldSalesScope): ProductOrderScope => ({
  tenantId: scope.tenantId,
  environment: scope.environment,
});

/** A product as the sales app shows it. The cost never leaves the server. */
export interface CatalogProduct {
  id: string;
  code: string | null;
  gtin: string | null;
  description: string;
  ncm: string | null;
  cfop: string | null;
  unit: string | null;
  unitPrice: number | null;
  stockQuantity: number | null;
  stockMin: number | null;
  /** Changes when the photo changes; null = no photo. */
  photo: string | null;
}

/** What the customer usually buys, from their orders of the last months. */
export interface UsualProduct {
  productId: string;
  /** In how many orders. */
  times: number;
  /** Quantity of the last one. */
  lastQuantity: number;
}

export interface FieldCustomer {
  taxId: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: CustomerAddress | null;
  /** Null = no salesperson yet: every one of the company sees the customer. */
  salespersonId: string | null;
  /** Visit days, one bit each: 1 Sunday, 2 Monday, 4 Tuesday... 64 Saturday. */
  weekdays: number;
  /** Order of the visit on the day. */
  position: number;
  /** Last order or note, ISO; null = never bought. */
  lastPurchaseAt: string | null;
  overdueCents: number;
  /** Due date of the oldest overdue title, YYYY-MM-DD. */
  overdueSince: string | null;
  usual: UsualProduct[];
}

export const VISIT_OUTCOMES = [
  'stocked',
  'price',
  'competitor',
  'no_money',
  'absent',
  'closed',
  'other',
] as const;
/** Why the visit ended without an order. */
export type VisitOutcome = (typeof VISIT_OUTCOMES)[number];

export interface Visit {
  /** Made by the app: sending the same visit twice saves it once. */
  id: string;
  salespersonId: string;
  customerTaxId: string | null;
  customerName: string;
  outcome: VisitOutcome;
  note: string | null;
  visitedAt: Date;
}

/** What one salesperson did in the month, besides the notes (see the commission report). */
export interface TeamActivity {
  salespersonId: string;
  orders: number;
  /** Orders of the month, the declined ones left out. */
  soldCents: number;
  visits: number;
  customers: number;
}

export interface CustomerInput {
  taxId: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: CustomerAddress | null;
}

export interface CustomerAssignment {
  salespersonId: string | null;
  weekdays: number;
  position: number;
}

export interface ProductPhoto {
  mime: string;
  content: Buffer;
  version: string;
}

export const MAX_PHOTO_BYTES = 60_000;

/** The type the bytes really are, whatever the sender says; null when it is not an accepted image. */
export function photoMime(content: Buffer): string | null {
  if (content.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])))
    return 'image/jpeg';
  if (
    content
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    content.subarray(0, 4).toString('latin1') === 'RIFF' &&
    content.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

/** The lowest price the customer has a right to: list, promotion of the day or atacado. */
export function priceOfDay(
  listPrice: number,
  rule: PriceRule | undefined,
  quantity: number,
  day: string,
): number {
  let price = listPrice;
  if (
    rule?.promoPrice &&
    rule.promoStartsOn &&
    rule.promoEndsOn &&
    rule.promoStartsOn <= day &&
    day <= rule.promoEndsOn
  )
    price = Math.min(price, Number(rule.promoPrice));
  if (
    rule?.wholesalePrice &&
    rule.wholesaleMinQuantity &&
    quantity >= Number(rule.wholesaleMinQuantity)
  )
    price = Math.min(price, Number(rule.wholesalePrice));
  return price;
}

/** What the line may cost at least, in cents, with the largest discount of the salesperson. */
export function lineFloorCents(
  price: number,
  quantity: number,
  maxDiscountPercent: number,
): number {
  // One cent of slack: the app rounds the discount to the cent.
  return (
    Math.floor(price * quantity * 100 * (1 - maxDiscountPercent / 100)) - 1
  );
}

const DAY_MS = 86_400_000;
/** A visit may arrive late, from a phone without signal, but not be made up for any date. */
export function visitDateAccepted(visitedAt: Date, now: Date): boolean {
  const age = now.getTime() - visitedAt.getTime();
  return age >= -DAY_MS && age <= 60 * DAY_MS;
}
/** An order taken without signal keeps the promotion of the day it was taken, for up to 3 days. */
export function orderDay(takenAt: Date | null, now: Date): string {
  const age = takenAt ? now.getTime() - takenAt.getTime() : 0;
  const at = takenAt && age >= 0 && age <= 3 * DAY_MS ? takenAt : now;
  return new Date(at.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * The lines as they are saved: the fiscal data comes from the product, never from the app. Each
 * problem names the product, so the salesperson knows what to change.
 */
export type LineProblem =
  | { code: 'FIELD_SALES_PRODUCT_UNAVAILABLE'; description: string }
  | {
      code: 'FIELD_SALES_DISCOUNT_ABOVE_LIMIT';
      description: string;
      minimumCents: number;
    };

export function resolveLines(
  lines: readonly {
    productId: string;
    quantity: number;
    unitPrice: number;
    discount: number;
  }[],
  products: ReadonlyMap<string, CatalogProduct>,
  rules: ReadonlyMap<string, PriceRule>,
  day: string,
  maxDiscountPercent: number | null,
): ProductOrderItem[] | LineProblem {
  const items: ProductOrderItem[] = [];
  for (const line of lines) {
    const product = products.get(line.productId);
    if (!product?.ncm || product.unitPrice === null)
      return {
        code: 'FIELD_SALES_PRODUCT_UNAVAILABLE',
        description: product?.description ?? 'Produto removido do catálogo',
      };
    if (maxDiscountPercent !== null) {
      const price = priceOfDay(
        product.unitPrice,
        rules.get(product.id),
        line.quantity,
        day,
      );
      const minimumCents = lineFloorCents(
        price,
        line.quantity,
        maxDiscountPercent,
      );
      const sold =
        Math.round(line.quantity * line.unitPrice * 100) -
        Math.round(line.discount * 100);
      if (sold < minimumCents)
        return {
          code: 'FIELD_SALES_DISCOUNT_ABOVE_LIMIT',
          description: product.description,
          minimumCents: minimumCents + 1,
        };
    }
    items.push({
      productId: product.id,
      code: product.code ?? '',
      gtin: product.gtin,
      description: product.description.slice(0, 120),
      ncm: product.ncm,
      cfop: product.cfop ?? '5102',
      unit: (product.unit ?? 'UN').toUpperCase(),
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discount: line.discount,
    });
  }
  return items;
}

export interface SalesCompany {
  id: string;
  name: string;
}

export abstract class FieldSalesRepository {
  /** With `memberEmail`, only the companies where that member is an active salesperson. */
  abstract companies(
    scope: Omit<FieldSalesScope, 'companyId'>,
    memberEmail: string | null,
  ): Promise<SalesCompany[]>;
  abstract products(scope: FieldSalesScope): Promise<CatalogProduct[]>;
  /** `visibleTo` leaves out the customers of the other salespeople. */
  abstract customers(
    scope: FieldSalesScope,
    today: string,
    visibleTo: string | null,
  ): Promise<FieldCustomer[]>;
  abstract assignment(
    scope: FieldSalesScope,
    taxId: string,
  ): Promise<CustomerAssignment | null>;
  /**
   * True when the customer is of someone else in another company of the account and never had a note
   * of this one: the companies share the customer list, the salespeople do not.
   */
  abstract heldElsewhere(
    scope: FieldSalesScope,
    taxId: string,
    salespersonId: string,
  ): Promise<boolean>;
  /**
   * Null `salespersonId` frees the customer. False when it is not a saved customer, or when
   * `onlyIfFree` and someone else took it first.
   */
  abstract assign(
    scope: FieldSalesScope,
    taxId: string,
    input: CustomerAssignment,
    onlyIfFree?: boolean,
  ): Promise<boolean>;
  /** Creates or changes the customer; an empty field keeps what was saved. True when it is new. */
  abstract saveCustomer(
    scope: FieldSalesScope,
    input: CustomerInput,
  ): Promise<boolean>;
  abstract saveVisit(scope: FieldSalesScope, visit: Visit): Promise<void>;
  abstract visits(
    scope: FieldSalesScope,
    from: Date,
    to: Date,
    salespersonId: string | null,
  ): Promise<Visit[]>;
  abstract activity(
    scope: FieldSalesScope,
    from: Date,
    to: Date,
  ): Promise<TeamActivity[]>;
  abstract photo(
    scope: FieldSalesScope,
    productId: string,
  ): Promise<ProductPhoto | null>;
  /** False when the product is not one of the company's. */
  abstract savePhoto(
    scope: FieldSalesScope,
    productId: string,
    photo: ProductPhoto,
  ): Promise<boolean>;
  abstract removePhoto(
    scope: FieldSalesScope,
    productId: string,
  ): Promise<void>;
}
