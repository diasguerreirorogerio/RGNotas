"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Check, ClipboardList, FileText, Pencil, Plus, Printer, RotateCcw, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { QuoteForm } from "@/components/quotes/quote-form";
import { companies as companiesApi, quotes as api, type Quote } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/i18n-helpers";
import { quoteInvoiceHref } from "@/lib/invoice-copy";
import { formatBrl } from "@/lib/platform-admin";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const PAGE_SIZE = 50;
const TABS = ["all", "open", "accepted", "declined", "invoiced"] as const;
type Tab = (typeof TABS)[number];
const day = (iso: string) => `${iso}T12:00:00`;

/** Orçamentos: service proposals that become an NFS-e with one tap. */
export default function QuotesPage() {
  const t = useTranslations("Quotes");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const toast = useToast();
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const canEdit = can("nfse.invoices.issue");

  const [tab, setTab] = useState<Tab>("all");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ items: Quote[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [editing, setEditing] = useState<Quote | null | undefined>(undefined);
  const [removing, setRemoving] = useState<Quote | null>(null);

  useEffect(() => {
    let active = true;
    api.list({ status: tab === "all" ? undefined : tab, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((value) => { if (active) { setData(value); setError(null); } })
      .catch((cause: unknown) => { if (active) setError(apiError(cause, t("loadFailed"))); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // The quotes belong to the environment in use: reload when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, page, fiscalEnvironment, revision]);

  useEffect(() => {
    if (!canEdit) return;
    let active = true;
    companiesApi.list({ limit: 100 })
      .then((value) => { if (active) setCompanies(value.items); })
      .catch(() => { if (active) setCompanies([]); });
    return () => { active = false; };
  }, [canEdit, fiscalEnvironment]);

  const reload = () => setRevision((value) => value + 1);

  async function run(id: string, action: () => Promise<unknown>, done: string) {
    setBusy(id);
    try { await action(); toast.success(done); }
    catch (cause) { toast.error(apiError(cause, t("failed"))); }
    finally { setBusy(null); reload(); }
  }

  async function confirmRemove() {
    if (!removing) return;
    const quote = removing;
    setRemoving(null);
    await run(quote.id, () => api.remove(quote.id), t("removed"));
  }

  function saved() {
    setEditing(undefined);
    toast.success(t("saved"));
    reload();
  }

  function status(quote: Quote) {
    if (quote.status === "invoiced") return <Badge variant="accent">{t("status.invoiced")}</Badge>;
    if (quote.status === "declined") return <Badge variant="gray">{t("status.declined")}</Badge>;
    const main = quote.status === "accepted" ? <Badge variant="info">{t("status.accepted")}</Badge> : <Badge variant="warn">{t("status.open")}</Badge>;
    return quote.expired ? <span className="flex flex-wrap gap-1.5">{main}<Badge variant="danger">{t("status.expired")}</Badge></span> : main;
  }

  const columns: Column<Quote>[] = [
    {
      id: "quote", header: t("columns.quote"), primary: true,
      cell: (q) => (
        <span className="flex flex-col">
          <Link href={`/app/quotes/${encodeURIComponent(q.id)}`} className="font-medium text-text hover:underline">{t("number", { number: q.number })} · {q.customer.name}</Link>
          <span className="line-clamp-1 text-[13px] text-text-3">{q.service.description}</span>
        </span>
      ),
    },
    { id: "amount", header: t("columns.amount"), align: "right", cell: (q) => <span className="tabular-nums text-text">{formatBrl(q.amountCents, locale)}</span> },
    { id: "validUntil", header: t("columns.validUntil"), cell: (q) => <span className="tabular-nums text-[13px] text-text-2">{q.validUntil ? formatDate(day(q.validUntil), locale) : t("noValidity")}</span> },
    { id: "status", header: t("columns.status"), cell: status },
    {
      id: "actions", header: t("columns.actions"), action: true, align: "right",
      cell: (q) => {
        const label = { number: q.number };
        if (q.status === "invoiced") {
          return q.invoiceId ? <Link href={`/app/invoices/${encodeURIComponent(q.invoiceId)}`} className="btn btn-ghost"><FileText size={15} aria-hidden /> {t("viewInvoice")}</Link> : null;
        }
        return (
          <span className="flex flex-wrap justify-end gap-1">
            {canEdit && q.status !== "declined" && (
              <Link href={quoteInvoiceHref(q.id)} className="btn btn-secondary" aria-label={t("issueFor", label)}><FileText size={15} aria-hidden /> {t("issue")}</Link>
            )}
            <Link href={`/app/quotes/${encodeURIComponent(q.id)}`} className="btn btn-ghost"><Printer size={15} aria-hidden /> {t("print")}</Link>
            {canEdit && q.status === "open" && (
              <>
                <Button variant="ghost" disabled={busy === q.id} onClick={() => setEditing(q)} aria-label={t("editFor", label)}><Pencil size={15} aria-hidden /> {t("edit")}</Button>
                <Button variant="ghost" disabled={busy === q.id} onClick={() => void run(q.id, () => api.setStatus(q.id, "accepted"), t("accepted"))} aria-label={t("acceptFor", label)}><Check size={15} aria-hidden /> {t("accept")}</Button>
                <Button variant="ghost" disabled={busy === q.id} onClick={() => void run(q.id, () => api.setStatus(q.id, "declined"), t("declined"))} aria-label={t("declineFor", label)}><X size={15} aria-hidden /> {t("decline")}</Button>
              </>
            )}
            {canEdit && q.status !== "open" && (
              <Button variant="ghost" disabled={busy === q.id} onClick={() => void run(q.id, () => api.setStatus(q.id, "open"), t("reopened"))} aria-label={t("reopenFor", label)}><RotateCcw size={15} aria-hidden /> {t("reopen")}</Button>
            )}
            {canEdit && (
              <Button variant="ghost" disabled={busy === q.id} onClick={() => setRemoving(q)} aria-label={t("removeFor", label)}><Trash2 size={15} aria-hidden /> {t("remove")}</Button>
            )}
          </span>
        );
      },
    },
  ];

  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={canEdit ? <Button variant="accent" onClick={() => setEditing(null)}><Plus size={15} aria-hidden /> {t("new")}</Button> : undefined}
      />
      <div role="tablist" aria-label={t("tabs")} className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setPage(0); }}
            className={tab === key ? "-mb-px border-b-2 border-accent px-3 py-2 text-[14px] font-medium text-text" : "-mb-px border-b-2 border-transparent px-3 py-2 text-[14px] text-text-3 hover:text-text"}>
            {t(`tab.${key}`)}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {loading ? <DataTableSkeleton label={tc("loading")} /> : rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title={t(`empty.${tab}`)} description={t("empty.body")} />
      ) : (
        <div role="tabpanel" className="flex flex-col gap-3">
          <DataTable columns={columns} rows={rows} rowKey={(q) => q.id} caption={t("title")} />
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 text-[13px] text-text-3">
              <Button variant="ghost" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>{t("previous")}</Button>
              <span>{t("page", { page: page + 1, pages })}</span>
              <Button variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>{t("next")}</Button>
            </div>
          )}
        </div>
      )}
      <p className="text-[12.5px] text-text-4">{t("howTo")}</p>

      {canEdit && editing !== undefined && <QuoteForm key={editing?.id ?? "new"} open quote={editing} companies={companies} onClose={() => setEditing(undefined)} onSaved={saved} />}
      <Modal open={removing !== null} onClose={() => setRemoving(null)} title={t("removeTitle", { number: removing?.number ?? "" })}>
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-text-3">{t("removeBody")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoving(null)}>{t("keep")}</Button>
            <Button variant="danger" onClick={() => void confirmRemove()}>{t("confirmRemove")}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
