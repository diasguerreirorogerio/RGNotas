import type { CertificateRenewal } from "./api";
import type { NfeDocument, NfeNumberGap } from "./nfe";
import type { Invoice } from "./types";

/** One thing a company must act on, most urgent first. */
export type PendingKind =
  | "certificate_expired"
  | "contingency_overdue"
  | "contingency"
  | "manual_review"
  | "reconciliation"
  | "cancelling_stuck"
  | "certificate_expiring"
  | "number_gap";

export interface PendingItem {
  kind: PendingKind;
  /** Stable key for the list. */
  key: string;
  companyId: string | null;
  href: string;
  /** Note number, series range, days left… shown with the text of the kind. */
  detail: string;
  /** ISO time that orders items of the same kind (oldest first); null when there is none. */
  at: string | null;
}

export const PENDING_ORDER: readonly PendingKind[] = [
  "certificate_expired",
  "contingency_overdue",
  "contingency",
  "manual_review",
  "reconciliation",
  "cancelling_stuck",
  "certificate_expiring",
  "number_gap",
];

/** A cancellation still running after this long is shown: the SEFAZ usually answers in seconds. */
export const CANCELLING_STUCK_MS = 60 * 60 * 1000;

export interface PendingSources {
  invoices: Invoice[];
  notes: NfeDocument[];
  gaps: (NfeNumberGap & { model: "nfe" | "nfce" })[];
  certificates: CertificateRenewal[];
}

const noteLabel = (doc: Pick<NfeDocument, "type" | "series" | "number">) =>
  `${doc.type === "nfce" ? "NFC-e" : "NF-e"} ${doc.number ?? "—"}${doc.series !== null ? `/${doc.series}` : ""}`;

/** Everything waiting for the person, sorted by urgency and then by age. */
export function buildPending(sources: PendingSources, now: Date = new Date()): PendingItem[] {
  const items: PendingItem[] = [];
  for (const cert of sources.certificates) {
    items.push({
      kind: cert.expired ? "certificate_expired" : "certificate_expiring",
      key: `cert:${cert.companyId}`,
      companyId: cert.companyId,
      href: `/app/companies/${cert.companyId}`,
      detail: cert.expired ? cert.companyName : `${cert.companyName} · ${cert.daysLeft}`,
      at: cert.validUntil,
    });
  }
  for (const doc of sources.notes) {
    const base = { key: `note:${doc.id}`, companyId: doc.companyId, href: `/app/nfe/${doc.id}`, detail: noteLabel(doc) };
    if (doc.status === "contingency_pending") {
      const overdue = doc.contingencyDeadlineAt ? new Date(doc.contingencyDeadlineAt).getTime() <= now.getTime() : false;
      items.push({ ...base, kind: overdue ? "contingency_overdue" : "contingency", at: doc.contingencyDeadlineAt ?? doc.contingencyAt ?? doc.createdAt });
    } else if (doc.status === "manual_review") {
      items.push({ ...base, kind: "manual_review", at: doc.updatedAt });
    } else if (doc.status === "reconciliation_required") {
      items.push({ ...base, kind: "reconciliation", at: doc.updatedAt });
    } else if (doc.status === "cancelling") {
      const since = doc.cancelRequestedAt ?? doc.updatedAt;
      if (now.getTime() - new Date(since).getTime() >= CANCELLING_STUCK_MS) items.push({ ...base, kind: "cancelling_stuck", at: since });
    }
  }
  for (const invoice of sources.invoices) {
    const base = { key: `nfse:${invoice.id}`, companyId: invoice.companyId, href: `/app/invoices/${invoice.id}`, detail: `NFS-e · ${invoice.customerName || invoice.serviceDescription || invoice.id.slice(0, 8)}` };
    if (invoice.status === "manual_review") items.push({ ...base, kind: "manual_review", at: invoice.updatedAt });
    else if (invoice.status === "reconciliation_required") items.push({ ...base, kind: "reconciliation", at: invoice.updatedAt });
  }
  for (const gap of sources.gaps) {
    items.push({
      kind: "number_gap",
      key: `gap:${gap.model}:${gap.companyId}:${gap.series}:${gap.start}`,
      companyId: gap.companyId,
      href: `/app/nfe/number-gaps`,
      detail: `${gap.model === "nfce" ? "NFC-e" : "NF-e"} ${gap.series}: ${gap.start === gap.end ? gap.start : `${gap.start}–${gap.end}`}`,
      at: null,
    });
  }
  const rank = (kind: PendingKind) => PENDING_ORDER.indexOf(kind);
  return items.sort((a, b) => rank(a.kind) - rank(b.kind) || (a.at ?? "").localeCompare(b.at ?? "") || a.key.localeCompare(b.key));
}
