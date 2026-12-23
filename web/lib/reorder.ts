import type { ProductSalesLine } from "./product-sales";
import type { ProductFavorite } from "./types";

/** One line of the purchase order: what to buy of a product and why. */
export interface ReorderLine {
  productId: string;
  code: string;
  gtin: string | null;
  description: string;
  unit: string;
  stock: number;
  stockMin: number | null;
  /** Net units sold per day in the period looked at. */
  dailySales: number;
  /** Whole units to buy (0 when the stock covers the target). */
  suggested: number;
  costPrice: number | null;
}

/**
 * Tracked products that need buying: below the minimum, or whose stock does not last the days to cover at
 * the pace of the period. Suggested = what reaches max(minimum, daily sales × days to cover) above the
 * stock, rounded up to a whole unit. Products without stock control never show.
 */
export function buildReorder(
  products: ProductFavorite[],
  sales: Pick<ProductSalesLine, "productId" | "quantity">[],
  periodDays: number,
  coverDays: number,
): ReorderLine[] {
  const sold = new Map<string, number>();
  for (const line of sales) if (line.productId) sold.set(line.productId, (sold.get(line.productId) ?? 0) + Number(line.quantity));
  const lines: ReorderLine[] = [];
  for (const product of products) {
    if (product.stockQuantity == null) continue;
    const daily = Math.max(0, (sold.get(product.id) ?? 0) / Math.max(1, periodDays));
    const target = Math.max(product.stockMin ?? 0, daily * coverDays);
    const missing = target - product.stockQuantity;
    const low = product.stockMin != null && product.stockQuantity <= product.stockMin;
    if (missing <= 0 && !low) continue;
    lines.push({
      productId: product.id,
      code: product.code,
      gtin: product.gtin,
      description: product.description,
      unit: product.unit,
      stock: product.stockQuantity,
      stockMin: product.stockMin ?? null,
      dailySales: Math.round(daily * 100) / 100,
      suggested: Math.max(missing > 0 ? Math.ceil(missing - 1e-9) : 0, low && missing <= 0 ? 1 : 0),
      costPrice: product.costPrice ?? null,
    });
  }
  return lines.sort((a, b) => a.stock - (a.stockMin ?? 0) - (b.stock - (b.stockMin ?? 0)) || a.description.localeCompare(b.description, "pt-BR"));
}

/** The order as plain text, ready for WhatsApp or e-mail. */
export function reorderText(companyName: string, lines: { description: string; code: string; unit: string; quantity: number }[], note: string): string {
  const rows = lines.filter((l) => l.quantity > 0).map((l) => `• ${l.quantity} ${l.unit} — ${l.description}${l.code ? ` (cód. ${l.code})` : ""}`);
  return [`Pedido de compra — ${companyName}`, "", ...rows, ...(note.trim() ? ["", note.trim()] : [])].join("\n");
}

/** CSV with ; for Excel in Portuguese. */
export function reorderCsv(lines: { code: string; gtin: string | null; description: string; unit: string; quantity: number; costPrice: number | null }[]): string {
  const cell = (v: string | number | null) => {
    const text = v === null ? "" : String(v);
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = ["Código", "GTIN", "Produto", "Unidade", "Quantidade", "Custo unitário", "Total"];
  const body = lines.filter((l) => l.quantity > 0).map((l) => [l.code, l.gtin, l.description, l.unit, l.quantity, l.costPrice === null ? null : l.costPrice.toFixed(2).replace(".", ","), l.costPrice === null ? null : (l.costPrice * l.quantity).toFixed(2).replace(".", ",")]);
  return "\uFEFF" + [head, ...body].map((row) => row.map(cell).join(";")).join("\r\n") + "\r\n";
}
