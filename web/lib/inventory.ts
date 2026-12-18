import type { Inventory } from "@/lib/types";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";

/** The inventory as a spreadsheet: one row per product and the total at the end. */
export function inventoryXlsx(inventory: Inventory, companyName: string): Blob {
  const header = ["Código", "Produto", "NCM", "Unidade", "Quantidade", "Custo unitário", "Total"];
  const rows = inventory.lines.map((line) => [line.code, line.description, line.ncm, line.unit, line.quantity, line.unitCost, line.total]);
  const bytes = buildXlsx([{
    name: "Inventário",
    rows: [[`Inventário de ${companyName} em ${brDate(inventory.date)}`], [], header, ...rows, [], ["", "Total", "", "", "", "", inventory.totalValue]],
  }]);
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: XLSX_MIME });
}

/** 2026-12-31 → 31/12/2026. */
export function brDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

/** The last 31/12, or this year's in December (São Paulo time), as the API picks when no day is sent. */
export function defaultInventoryDate(now: Date = new Date()): string {
  const local = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const year = local.getUTCMonth() === 11 ? local.getUTCFullYear() : local.getUTCFullYear() - 1;
  return `${year}-12-31`;
}

/** A file name without accents or spaces: inventario-acme-2026-12-31.xlsx. */
export function inventoryFileName(companyName: string, date: string): string {
  const slug = companyName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "empresa";
  return `inventario-${slug}-${date}.xlsx`;
}
