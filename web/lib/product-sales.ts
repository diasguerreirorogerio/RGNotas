import { idPath, query, request, unwrap } from "./api";
import { buildXlsx, XLSX_MIME } from "./xlsx";

type Envelope<T> = { data: T };

/** One product sold in the period, net of what customers gave back (NF-e de devolução). */
export interface ProductSalesLine {
  productId: string | null;
  code: string;
  description: string;
  unit: string;
  quantity: string;
  returned: string;
  amount: string;
  notes: number;
  lastSoldAt: string | null;
  stockQuantity: string | null;
  /** Net quantity × the product's current unit cost; null when the product has no cost. */
  cost?: string | null;
  profit?: string | null;
  /** Percent of the amount, one decimal; negative below cost. */
  margin?: number | null;
}

/** A product of the catalog that did not sell in the period. */
export interface IdleProduct {
  productId: string;
  code: string;
  description: string;
  unit: string;
  stockQuantity: string | null;
  lastSoldAt: string | null;
}

export interface ProductSalesReport {
  from: string;
  to: string;
  generatedAt: string;
  products: ProductSalesLine[];
  idle: IdleProduct[];
  totals: {
    quantityLines: number;
    amount: string;
    returnedAmount: string;
    /** Only the lines with a known cost. */
    costedAmount?: string;
    cost?: string;
    profit?: string;
    margin?: number | null;
    belowCost?: number;
  };
  truncated: boolean;
}

export const productSales = {
  /** From and to are YYYY-MM-DD in São Paulo, both included; left out, the last 30 days. */
  get: async (companyId: string, period: { from?: string; to?: string }, signal?: AbortSignal) =>
    unwrap(await request<Envelope<ProductSalesReport>>(`/companies/${idPath(companyId)}/product-sales${query(period)}`, { signal })),
};

export type SalesSort = "amount" | "quantity" | "margin";

/** The sold list as the person asked: by revenue (as it comes) or by quantity, ties by name. */
export function sortSales(lines: ProductSalesLine[], by: SalesSort): ProductSalesLine[] {
  if (by === "amount") return lines;
  // Lowest margin first: the products sold below cost come to the top; those without cost go last.
  if (by === "margin")
    return [...lines].sort((a, b) => (a.margin ?? Infinity) - (b.margin ?? Infinity) || a.description.localeCompare(b.description, "pt-BR"));
  return [...lines].sort((a, b) => Number(b.quantity) - Number(a.quantity) || a.description.localeCompare(b.description, "pt-BR"));
}

/** Today and 29 days before it, in São Paulo time: the period the API picks when none is sent. */
export function defaultSalesPeriod(now: Date = new Date()): { from: string; to: string } {
  const local = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const to = local.toISOString().slice(0, 10);
  const from = new Date(local.getTime() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { from, to };
}

/** 2026-12-31 → 31/12/2026. */
export const brDate = (date: string): string => date.split("-").reverse().join("/");

/** Days between a sale and the end of the period, or null when it never sold in the year looked at. */
export function daysWithoutSale(lastSoldAt: string | null, to: string): number | null {
  if (!lastSoldAt) return null;
  const end = new Date(`${to}T23:59:59-03:00`).getTime();
  return Math.max(0, Math.floor((end - new Date(lastSoldAt).getTime()) / (24 * 60 * 60 * 1000)));
}

/** The report as a spreadsheet: one sheet for what sold and one for what did not. */
export function productSalesXlsx(report: ProductSalesReport, companyName: string): Blob {
  const title = `Vendas por produto de ${companyName}, de ${brDate(report.from)} a ${brDate(report.to)}`;
  const num = (value: string | null) => (value === null ? null : Number(value));
  const bytes = buildXlsx([
    {
      name: "Vendidos",
      rows: [
        [title], [],
        ["Código", "Produto", "Unidade", "Quantidade", "Devolvido", "Valor (R$)", "Notas", "Estoque", "Custo (R$)", "Lucro (R$)", "Margem (%)"],
        ...report.products.map((line) => [line.code, line.description, line.unit, num(line.quantity), num(line.returned), num(line.amount), line.notes, num(line.stockQuantity), num(line.cost ?? null), num(line.profit ?? null), line.margin ?? null]),
        [], ["", "Total", "", "", "", num(report.totals.amount), "", "", num(report.totals.cost ?? null), num(report.totals.profit ?? null), report.totals.margin ?? null],
      ],
    },
    {
      name: "Parados",
      rows: [
        [title], [],
        ["Código", "Produto", "Unidade", "Estoque", "Última venda"],
        ...report.idle.map((product) => [product.code, product.description, product.unit, num(product.stockQuantity), product.lastSoldAt ? brDate(new Date(new Date(product.lastSoldAt).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10)) : "Sem venda em 12 meses"]),
      ],
    },
  ]);
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: XLSX_MIME });
}

/** vendas-por-produto-acme-2026-12-01-a-2026-12-31.xlsx */
export function productSalesFileName(companyName: string, from: string, to: string): string {
  const slug = companyName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "empresa";
  return `vendas-por-produto-${slug}-${from}-a-${to}.xlsx`;
}
