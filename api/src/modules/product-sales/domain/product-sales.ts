import { DateTime } from 'luxon';

const ZONE = 'America/Sao_Paulo';

/** At most a year and a day in one report, as the revenue report allows two. */
export const PRODUCT_SALES_MAX_DAYS = 366;
/** The last sale of a product is looked for this far back from the end of the period. */
export const LAST_SALE_LOOKBACK_DAYS = 365;
/** More product lines than this, sold or idle, are cut (largest first): the report says so. */
export const PRODUCT_SALES_MAX_LINES = 1000;

export interface ProductSalesPeriod {
  /** YYYY-MM-DD, São Paulo time, both included. */
  from: string;
  to: string;
}

/** One product line of the notes: a product of the catalog, or a code/description not in it. */
export interface ProductSalesRow {
  productId: string | null;
  code: string;
  description: string;
  unit: string;
  /** In the period: sold (NFC-e and NF-e de venda) and given back (NF-e de devolução). */
  soldQuantity: string;
  returnedQuantity: string;
  soldAmount: string;
  returnedAmount: string;
  notes: number;
  /** Last sale up to the end of the period, in the lookback window, or null. */
  lastSoldAt: string | null;
}

export interface CatalogProduct {
  id: string;
  code: string;
  description: string;
  unit: string;
  stockQuantity: string | null;
  /** Unit cost saved on the product, in reais; null when unknown. */
  costPrice: string | null;
}

export interface ProductSalesLine {
  productId: string | null;
  code: string;
  description: string;
  unit: string;
  /** Sold less returned. */
  quantity: string;
  returned: string;
  /** Sold less returned, in reais with two decimals. */
  amount: string;
  notes: number;
  lastSoldAt: string | null;
  stockQuantity: string | null;
  /** Net quantity × the product's current unit cost, in reais; null when the cost is unknown. */
  cost: string | null;
  /** amount − cost, in reais; null when the cost is unknown. */
  profit: string | null;
  /** Profit over the amount, in percent with 1 decimal; null without cost or with no revenue. */
  margin: number | null;
}

export interface IdleProduct {
  productId: string;
  code: string;
  description: string;
  unit: string;
  stockQuantity: string | null;
  /** Last sale in the 12 months before the end of the period, or null for none. */
  lastSoldAt: string | null;
}

export interface ProductSalesReport extends ProductSalesPeriod {
  generatedAt: string;
  products: ProductSalesLine[];
  idle: IdleProduct[];
  /** Totals of all lines, also of those cut. */
  totals: {
    quantityLines: number;
    amount: string;
    returnedAmount: string;
    /** Sums of the lines with a known cost only (all lines, also those cut). */
    costedAmount: string;
    cost: string;
    profit: string;
    margin: number | null;
    /** Lines sold below cost (negative profit). */
    belowCost: number;
  };
  truncated: boolean;
}

export class ProductSalesPeriodError extends Error {}

/** The period asked, or the last 30 days ending today in São Paulo; never a day in the future. */
export function salesPeriod(
  from: string | undefined,
  to: string | undefined,
  now: Date = new Date(),
): ProductSalesPeriod {
  const today = DateTime.fromJSDate(now).setZone(ZONE).startOf('day');
  const end = to ? day(to) : today;
  const start = from ? day(from) : end.minus({ days: 29 });
  if (end > today) throw new ProductSalesPeriodError('to is in the future');
  if (start > end) throw new ProductSalesPeriodError('from is after to');
  if (end.diff(start, 'days').days + 1 > PRODUCT_SALES_MAX_DAYS)
    throw new ProductSalesPeriodError('period longer than 366 days');
  return { from: start.toISODate()!, to: end.toISODate()! };
}

function day(value: string): DateTime {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? DateTime.fromISO(value, { zone: ZONE })
    : null;
  if (!parsed?.isValid)
    throw new ProductSalesPeriodError(`${value} is not YYYY-MM-DD`);
  return parsed;
}

/** The first day of the window where the last sale is looked for. */
export function lookbackStart(period: ProductSalesPeriod): string {
  const back = DateTime.fromISO(period.to, { zone: ZONE })
    .minus({ days: LAST_SALE_LOOKBACK_DAYS })
    .toISODate()!;
  return back < period.from ? back : period.from;
}

/** Cents of a decimal text, never through a float sum. */
const cents = (value: string): number => Math.round(Number(value) * 100);
const reais = (value: number): string => (value / 100).toFixed(2);
const quantity = (sold: string, returned: string): string =>
  trim(
    (Math.round(Number(sold) * 10_000) -
      Math.round(Number(returned) * 10_000)) /
      10_000,
  );
/** Profit over revenue, in percent with 1 decimal. */
export const marginOf = (
  amountCents: number,
  costCents: number,
): number | null =>
  amountCents > 0
    ? Math.round(((amountCents - costCents) / amountCents) * 1000) / 10
    : null;
const trim = (value: number): string =>
  Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));

/**
 * The sold products of the period, largest revenue first, and the products of the catalog that did
 * not sell in it (more stock first). A line with only devoluções in the period stays in the sold
 * list with a negative quantity: the person sees what came back.
 */
export function buildProductSales(
  period: ProductSalesPeriod,
  rows: ProductSalesRow[],
  catalog: CatalogProduct[],
  now: Date = new Date(),
): ProductSalesReport {
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const active = rows.filter(
    (row) =>
      Number(row.soldQuantity) !== 0 || Number(row.returnedQuantity) !== 0,
  );
  const lines: ProductSalesLine[] = active
    .map((row) => {
      // A line of the catalog goes by the product's own name, whatever the note called it.
      const product = row.productId ? byId.get(row.productId) : undefined;
      const net = quantity(row.soldQuantity, row.returnedQuantity);
      const amountCents = cents(row.soldAmount) - cents(row.returnedAmount);
      const costCents =
        product?.costPrice != null
          ? Math.round(Number(net) * Number(product.costPrice) * 100)
          : null;
      return {
        productId: row.productId,
        code: product?.code || row.code,
        description: product?.description ?? row.description,
        unit: product?.unit || row.unit,
        quantity: net,
        returned: trim(Number(row.returnedQuantity)),
        amount: reais(amountCents),
        notes: row.notes,
        lastSoldAt: row.lastSoldAt,
        stockQuantity: product?.stockQuantity ?? null,
        cost: costCents === null ? null : reais(costCents),
        profit: costCents === null ? null : reais(amountCents - costCents),
        margin: costCents === null ? null : marginOf(amountCents, costCents),
      };
    })
    .sort(
      (a, b) =>
        cents(b.amount) - cents(a.amount) ||
        a.description.localeCompare(b.description, 'pt-BR'),
    );
  const soldIds = new Set(
    rows
      .filter((row) => row.productId && Number(row.soldQuantity) > 0)
      .map((row) => row.productId),
  );
  const lastOf = new Map(
    rows
      .filter((row) => row.productId)
      .map((row) => [row.productId as string, row.lastSoldAt]),
  );
  const idle: IdleProduct[] = catalog
    .filter((product) => !soldIds.has(product.id))
    .map((product) => ({
      productId: product.id,
      code: product.code,
      description: product.description,
      unit: product.unit,
      stockQuantity: product.stockQuantity,
      lastSoldAt: lastOf.get(product.id) ?? null,
    }))
    .sort(
      (a, b) =>
        Number(b.stockQuantity ?? -Infinity) -
          Number(a.stockQuantity ?? -Infinity) ||
        (a.lastSoldAt ?? '').localeCompare(b.lastSoldAt ?? '') ||
        a.description.localeCompare(b.description, 'pt-BR'),
    );
  const costed = lines.filter((line) => line.cost !== null);
  const costedAmount = costed.reduce((sum, l) => sum + cents(l.amount), 0);
  const costTotal = costed.reduce((sum, l) => sum + cents(l.cost!), 0);
  return {
    ...period,
    generatedAt: now.toISOString(),
    products: lines.slice(0, PRODUCT_SALES_MAX_LINES),
    idle: idle.slice(0, PRODUCT_SALES_MAX_LINES),
    totals: {
      quantityLines: lines.length,
      amount: reais(lines.reduce((sum, line) => sum + cents(line.amount), 0)),
      returnedAmount: reais(
        active.reduce((sum, row) => sum + cents(row.returnedAmount), 0),
      ),
      costedAmount: reais(costedAmount),
      cost: reais(costTotal),
      profit: reais(costedAmount - costTotal),
      margin: marginOf(costedAmount, costTotal),
      belowCost: costed.filter((l) => cents(l.profit!) < 0).length,
    },
    truncated:
      lines.length > PRODUCT_SALES_MAX_LINES ||
      idle.length > PRODUCT_SALES_MAX_LINES,
  };
}

export interface ProductSalesScope extends ProductSalesPeriod {
  tenantId: string;
  environment: string;
  companyId: string;
}

export abstract class ProductSalesRepository {
  abstract rows(scope: ProductSalesScope): Promise<ProductSalesRow[]>;
  abstract catalog(scope: ProductSalesScope): Promise<CatalogProduct[]>;
}

/** 2026-12-31 → 2027-01-01: the exclusive end of a period of whole days. */
export function nextDay(date: string): string {
  return DateTime.fromISO(date, { zone: ZONE }).plus({ days: 1 }).toISODate()!;
}
