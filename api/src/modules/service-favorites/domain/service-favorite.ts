import type { StockAt } from './inventory';
/** A favorite is a service (to fill the NFS-e) or a product (to fill the NF-e and NFC-e items). */
export type FavoriteKind = 'service' | 'product';

export interface ServiceFavorite {
  id: string;
  tenantId: string;
  companyId: string;
  kind: FavoriteKind;
  /** Short name; on a product it is the start of the description. */
  label: string;
  description: string;
  /** cTribNac; only on a service. */
  serviceCode: string | null;
  /** Default amount in cents, when the service always costs the same. */
  amountCents: number | null;
  municipalityCode: string | null;
  /** Product fields (null on a service). */
  code: string | null;
  gtin: string | null;
  ncm: string | null;
  cest: string | null;
  cfop: string | null;
  unit: string | null;
  /** Price of one unit, in reais. */
  unitPrice: number | null;
  /** What one unit cost the company (from the purchase XML, the spreadsheet or typed), in reais. */
  costPrice: number | null;
  /** 102 or 400; null follows the company. */
  csosn: string | null;
  origin: number | null;
  /** Quantity on hand; null = the stock of this product is not tracked. */
  stockQuantity: number | null;
  /** At or below it the product is low on stock (null = no alert). */
  stockMin: number | null;
  createdAt: Date;
}

export type StockMovementKind =
  'sale' | 'sale_reversal' | 'purchase' | 'adjustment';

export interface StockMovement {
  id: string;
  kind: StockMovementKind;
  /** Signed: a sale takes away, a purchase adds. */
  quantity: number;
  balanceAfter: number;
  nfeDocumentId: string | null;
  note: string | null;
  createdAt: Date;
}

/** What the person sets by hand: the counted quantity (null stops tracking) and the minimum. */
export interface StockAdjustment {
  quantity: number | null;
  min: number | null;
  note: string | null;
}

/** What the person sets by hand on a product: the unit cost and the sale price. */
export interface ProductPricing {
  /** Null clears the cost. */
  costPrice: number | null;
  unitPrice: number;
}

/**
 * Margin over the sale price, in percent with 1 decimal: (price - cost) / price. Null when the cost
 * is unknown or the price is zero. Negative when the product sells below cost.
 */
export function marginPercent(
  product: Pick<ServiceFavorite, 'costPrice' | 'unitPrice'>,
): number | null {
  const { costPrice, unitPrice } = product;
  if (costPrice === null || unitPrice === null || unitPrice <= 0) return null;
  return Math.round(((unitPrice - costPrice) / unitPrice) * 1000) / 10;
}

/** True when a tracked product is at or below its minimum. */
export function isLowStock(
  product: Pick<ServiceFavorite, 'stockQuantity' | 'stockMin'>,
): boolean {
  return (
    product.stockQuantity !== null &&
    product.stockMin !== null &&
    product.stockQuantity <= product.stockMin
  );
}

/** What is saved; a service leaves the product fields out and the other way round. */
export interface NewServiceFavorite {
  kind?: FavoriteKind;
  label: string;
  description: string;
  serviceCode?: string | null;
  amountCents?: number | null;
  municipalityCode?: string | null;
  code?: string | null;
  gtin?: string | null;
  ncm?: string | null;
  cest?: string | null;
  cfop?: string | null;
  unit?: string | null;
  unitPrice?: number | null;
  /** Null or left out keeps the cost already saved. */
  costPrice?: number | null;
  csosn?: string | null;
  origin?: number | null;
  /** Purchase XML: quantity bought, added to the stock (starts tracking it). */
  stockAdd?: number | null;
  /** Purchase XML: where the quantity came from, kept on the movement. */
  stockNote?: string | null;
}

export abstract class IServiceFavoriteRepository {
  abstract list(
    companyId: string,
    tenantId: string,
    kind?: FavoriteKind,
  ): Promise<ServiceFavorite[]>;
  /** A product with the same description (any case) in the company is updated instead of repeated. */
  abstract create(
    companyId: string,
    tenantId: string,
    input: NewServiceFavorite,
  ): Promise<ServiceFavorite>;
  /** Saves many products at once (all or none), updating the ones whose description already exists. */
  abstract saveProducts(
    companyId: string,
    tenantId: string,
    inputs: NewServiceFavorite[],
  ): Promise<{ created: number; updated: number }>;
  /** Sets the counted quantity and the minimum of a product; null when it does not exist. */
  abstract adjustStock(
    id: string,
    companyId: string,
    tenantId: string,
    adjustment: StockAdjustment,
  ): Promise<ServiceFavorite | null>;
  /** Sets the unit cost and the sale price of a product; null when it does not exist. */
  abstract setPricing(
    id: string,
    companyId: string,
    tenantId: string,
    pricing: ProductPricing,
  ): Promise<ServiceFavorite | null>;
  /**
   * The products whose stock is tracked now and had a movement before `until`, each with its balance
   * after the last movement before that moment.
   */
  abstract stockAt(
    companyId: string,
    tenantId: string,
    until: Date,
  ): Promise<StockAt[]>;
  /** The latest movements of a product, newest first; null when it does not exist. */
  abstract stockMovements(
    id: string,
    companyId: string,
    tenantId: string,
    limit: number,
  ): Promise<StockMovement[] | null>;
  /** Returns false when the favorite does not exist for this tenant and company. */
  abstract delete(
    id: string,
    companyId: string,
    tenantId: string,
  ): Promise<boolean>;
}
