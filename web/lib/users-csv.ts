import type { PlatformUserRow } from "@/lib/platform-admin";

/** Excel and Sheets run a cell that starts with these as a formula: keep it text. */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: string | number | boolean | null): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  return /[",;\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const HEADER = ["email", "nome", "cadastro", "plano", "notas_no_mes", "saldo_avulso", "empresas", "ultima_atividade", "suspensa", "id"];

/** Admin → Usuários export: one line per user, `;` separated (opens straight in Excel pt-BR). */
export function usersCsv(rows: PlatformUserRow[]): string {
  const lines = rows.map((u) => [
    u.email, u.name, u.createdAt, u.planSlug, u.liveInvoicesThisMonth, u.avulsoBalance,
    u.companiesCount, u.lastActivityAt, u.suspended ? "sim" : "não", u.id,
  ].map(cell).join(";"));
  // The BOM makes Excel read the accents as UTF-8.
  return `﻿${[HEADER.join(";"), ...lines].join("\r\n")}\r\n`;
}
