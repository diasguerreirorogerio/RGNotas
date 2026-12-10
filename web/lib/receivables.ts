import type { Receivable, ReceivableFilter } from "@/lib/api";

export const RECEIVABLE_TABS: ReceivableFilter[] = ["open", "overdue", "paid", "cancelled", "all"];
const LABEL = { nfse: "NFS-e", nfe: "NF-e", nfce: "NFC-e" } as const;

/** "NF-e 77", "NFS-e 12"... */
export const noteLabel = (r: Pick<Receivable, "documentType" | "documentNumber">) => `${LABEL[r.documentType]}${r.documentNumber ? ` ${r.documentNumber}` : ""}`;
/** Where the note opens in the dashboard. */
export const noteHref = (r: Pick<Receivable, "documentType" | "documentId">) => (r.documentType === "nfse" ? `/app/invoices/${r.documentId}` : `/app/nfe/${r.documentId}`);
