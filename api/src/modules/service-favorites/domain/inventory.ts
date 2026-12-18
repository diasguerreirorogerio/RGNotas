import { Decimal } from '@/shared/types/money';
import type { ServiceFavorite } from './service-favorite';

/** One product on hand at the end of a day, with its value at the unit cost saved today. */
export interface InventoryLine {
  productId: string;
  description: string;
  code: string;
  ncm: string;
  unit: string;
  quantity: number;
  /** Null when the product has no cost: the line is listed without a value. */
  unitCost: number | null;
  /** quantity x unitCost, in reais with 2 decimals; null without a cost. */
  total: number | null;
}

export interface Inventory {
  /** The day asked for, YYYY-MM-DD (America/Sao_Paulo). */
  date: string;
  /** The moment the balances are taken at: the end of that day, or now for today or a later day. */
  asOf: string;
  lines: InventoryLine[];
  /** Sum of the line totals; lines without a cost or with a negative balance add nothing. */
  totalValue: number;
  /** Lines with stock and no cost. */
  withoutCost: number;
  /** Lines with a negative balance (sold more than was counted): they need a count. */
  negative: number;
}

/** A product as it stood at the end of the day: its balance after the last movement up to then. */
export interface StockAt {
  product: ServiceFavorite;
  quantity: number;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day written YYYY-MM-DD. */
export function isInventoryDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const day = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  return day.toISOString().slice(0, 10) === value;
}

/**
 * The end of a day in America/Sao_Paulo (UTC-3, no daylight saving since 2019): the first instant of the
 * next day. A day that has not ended yet gives now.
 */
export function endOfDay(date: string, now: Date = new Date()): Date {
  const next = new Date(`${date}T00:00:00-03:00`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.getTime() > now.getTime() ? now : next;
}

/** The last day of the previous year when asked in January to November, the 31/12 of this year in December. */
export function defaultInventoryDate(now: Date = new Date()): string {
  const local = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const year =
    local.getUTCMonth() === 11
      ? local.getUTCFullYear()
      : local.getUTCFullYear() - 1;
  return `${year}-12-31`;
}

/** The lines of the inventory: products with a balance other than zero, by description. */
export function buildInventory(
  date: string,
  asOf: Date,
  stock: StockAt[],
): Inventory {
  let totalValue = new Decimal(0);
  let withoutCost = 0;
  let negative = 0;
  const lines = stock
    .filter((item) => item.quantity !== 0)
    .sort((a, b) =>
      a.product.description.localeCompare(b.product.description, 'pt-BR'),
    )
    .map(({ product, quantity }): InventoryLine => {
      const unitCost = product.costPrice;
      const total =
        unitCost === null
          ? null
          : new Decimal(quantity).times(unitCost).toDecimalPlaces(2);
      if (total === null) withoutCost += 1;
      if (quantity < 0) negative += 1;
      else if (total !== null) totalValue = totalValue.plus(total);
      return {
        productId: product.id,
        description: product.description,
        code: product.code ?? '',
        ncm: product.ncm ?? '',
        unit: product.unit ?? 'UN',
        quantity,
        unitCost,
        total: total === null ? null : total.toNumber(),
      };
    });
  return {
    date,
    asOf: asOf.toISOString(),
    lines,
    totalValue: totalValue.toDecimalPlaces(2).toNumber(),
    withoutCost,
    negative,
  };
}
