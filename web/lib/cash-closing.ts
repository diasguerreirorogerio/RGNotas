import type { NfceCashClosing } from "@/lib/nfe";

/** What the printed closing says: the texts come from the page, already translated. */
export interface ClosingReceiptTexts {
  title: string;
  company: string;
  date: string;
  generatedAt: string;
  rows: Array<[label: string, value: string] | "rule">;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** An 80 mm receipt page of the closing, plain HTML with no outside resource. */
export function closingReceiptHtml(texts: ClosingReceiptTexts): string {
  const rows = texts.rows.map((row) => (row === "rule" ? '<hr>' : `<div class="row"><span>${escapeHtml(row[0])}</span><span>${escapeHtml(row[1])}</span></div>`)).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(texts.title)}</title><style>
@page { size: 80mm auto; margin: 4mm; }
body { font: 12px/1.35 monospace; width: 72mm; margin: 0; color: #000; }
h1 { font-size: 14px; text-align: center; margin: 0 0 4px; }
p { margin: 0; text-align: center; }
.row { display: flex; justify-content: space-between; gap: 8px; }
hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
</style></head><body><h1>${escapeHtml(texts.title)}</h1><p>${escapeHtml(texts.company)}</p><p>${escapeHtml(texts.date)}</p><hr>${rows}<hr><p>${escapeHtml(texts.generatedAt)}</p></body></html>`;
}

/** Prints the page through a hidden frame: no pop-up to be blocked. */
export function printHtml(html: string): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.position = "fixed"; frame.style.width = "0"; frame.style.height = "0"; frame.style.border = "0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) { frame.remove(); return; }
  doc.open(); doc.write(html); doc.close();
  frame.contentWindow.focus();
  frame.contentWindow.print();
  setTimeout(() => frame.remove(), 60_000);
}

/** Today in São Paulo, YYYY-MM-DD. */
export function todayInSaoPaulo(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Every means of the day, in the order of the receipt (cash first). */
export const meansOrder = (closing: NfceCashClosing) => [...closing.byMeans].sort((a, b) => (a.tPag === "01" ? -1 : b.tPag === "01" ? 1 : a.tPag.localeCompare(b.tPag)));
