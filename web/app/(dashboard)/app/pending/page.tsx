"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTableSkeleton } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { certificates, collectAll, companies as companiesApi, invoices } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { buildPending, type PendingItem, type PendingKind } from "@/lib/fiscal-pending";
import { listNfeAndNfce, listNumberGaps, type NfeDocument, type NfeStatus } from "@/lib/nfe";
import type { Company, Invoice } from "@/lib/types";

const NOTE_STATUSES: NfeStatus[] = ["contingency_pending", "manual_review", "reconciliation_required", "cancelling"];
const URGENT: ReadonlySet<PendingKind> = new Set(["certificate_expired", "contingency_overdue", "manual_review"]);

/** Pendências fiscais: what each company must act on, in one list. Every source is read with the member's own permissions. */
export default function PendingPage() {
  const t = useTranslations("Pending");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const { can } = useAuth();
  const [items, setItems] = useState<PendingItem[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [partial, setPartial] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let failed = false;
    const soft = <T,>(promise: Promise<T>, empty: T): Promise<T> =>
      promise.catch((cause: unknown) => {
        if (!signal.aborted) failed = true;
        void cause;
        return empty;
      });
    const canNfse = can("nfse.invoices.view");
    const canNfe = can("nfe.documents.view");
    void Promise.all([
      soft(collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, signal)), [] as Company[]),
      canNfse
        ? Promise.all((["manual_review", "reconciliation_required"] as const).map((status) => soft(invoices.list({ status, limit: 100 }, signal).then((p) => p.items), [] as Invoice[]))).then((lists) => lists.flat())
        : Promise.resolve([] as Invoice[]),
      canNfe
        ? Promise.all(NOTE_STATUSES.map((status) => soft(listNfeAndNfce({ status, limit: 100 }, signal).then((p) => p.items), [] as NfeDocument[]))).then((lists) => lists.flat())
        : Promise.resolve([] as NfeDocument[]),
      canNfe
        ? Promise.all((["nfe", "nfce"] as const).map((model) => soft(listNumberGaps(undefined, signal, model).then((gaps) => gaps.map((g) => ({ ...g, model }))), []))).then((lists) => lists.flat())
        : Promise.resolve([]),
      can("nfse.companies.view") ? soft(certificates.expiring(signal), []) : Promise.resolve([]),
    ]).then(([companyList, invoiceList, notes, gaps, certs]) => {
      if (signal.aborted) return;
      setNames(new Map(companyList.map((c) => [c.id, c.tradeName || c.legalName])));
      setItems(buildPending({ invoices: invoiceList, notes, gaps, certificates: certs }));
      setPartial(failed);
    });
    return () => controller.abort();
  }, [can, revision]);

  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { dateStyle: "short", timeStyle: "short" }) : null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={<Button variant="secondary" onClick={() => { setItems(null); setRevision((n) => n + 1); }}><RefreshCw size={15} aria-hidden /> {t("refresh")}</Button>}
      />
      {partial && <p role="alert" className="banner banner-warn">{t("partial")}</p>}
      {items === null ? <DataTableSkeleton label={tc("loading")} /> : items.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.body")} />
      ) : (
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-[12px] border border-border bg-surface" aria-label={t("title")}>
          {items.map((item) => {
            const at = when(item.at);
            const company = item.companyId ? names.get(item.companyId) : undefined;
            return (
              <li key={item.key}>
                <Link href={item.href} className="flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-hover">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex items-center gap-2 text-[14px] text-text">
                      {URGENT.has(item.kind) && <AlertTriangle size={14} className="flex-none text-danger" aria-hidden />}
                      {t(`kind.${item.kind}`)}
                      <span className="text-text-3">· {item.detail}</span>
                    </span>
                    <span className="text-[13px] text-text-3">
                      {t(`hint.${item.kind}`)}
                      {company ? ` · ${company}` : ""}
                      {at ? ` · ${at}` : ""}
                    </span>
                  </span>
                  <ChevronRight size={16} className="flex-none text-text-3" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
