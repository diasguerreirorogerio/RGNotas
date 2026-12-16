import type { PlatformSalesPayment } from "@/lib/platform-admin";

/** Excel and Sheets run a cell that starts with these as a formula: keep it text. */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Cents as "49,00", the way Excel pt-BR reads a number. */
const reais = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

const HEADER = ["pago_em", "email", "tipo", "plano", "ciclo", "notas", "forma", "situacao", "valor", "desconto", "cupom", "conta", "pagamento"];

/** Admin → Vendas export: one line per sale, `;` separated (opens straight in Excel pt-BR). */
export function salesCsv(rows: PlatformSalesPayment[]): string {
  const lines = rows.map((p) => [
    p.paidAt, p.email, p.kind, p.planSlug, p.cycle, p.units, p.provider, p.status,
    reais(p.amountCents), reais(p.discountCents), p.coupon, p.tenantId, p.id,
  ].map(cell).join(";"));
  // The BOM makes Excel read the accents as UTF-8.
  return `﻿${[HEADER.join(";"), ...lines].join("\r\n")}\r\n`;
}
