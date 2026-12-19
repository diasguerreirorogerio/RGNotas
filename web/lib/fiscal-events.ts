import type { FiscalEvent } from "@/lib/types";

/** Where the note behind an event of the panel opens in the dashboard. */
export function documentHref(event: FiscalEvent): string | null {
  if (!event.documentId) return null;
  if (event.source === "issued_nfse") return `/app/invoices/${event.documentId}`;
  if (event.source === "issued_nfe") return `/app/nfe/${event.documentId}`;
  if (event.source === "received_nfse") return "/app/invoices/received";
  return "/app/products/purchases";
}
