"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Check, FileText, Pencil, Plus, Receipt, RotateCcw, ShoppingBag, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { OrderForm } from "@/components/orders/order-form";
import { companies as companiesApi, productOrders as api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/i18n-helpers";
import { formatBrl } from "@/lib/platform-admin";
import type { ProductOrder } from "@/lib/product-orders";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const PAGE_SIZE = 50;
const TABS = ["all", "open", "accepted", "declined", "invoiced"] as const;
type Tab = (typeof TABS)[number];
const day = (iso: string) => `${iso}T12:00:00`;
const noteHref = (order: ProductOrder, type: "nfe" | "nfce") => `/app/nfe/new?type=${type}&order=${encodeURIComponent(order.id)}`;

/** Pedidos: products a customer ordered, that become an NF-e or a NFC-e with one tap. */
export default function OrdersPage() {
  const t = useTranslations("Orders");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const toast = useToast();
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const canEdit = can("nfe.documents.issue");

  const [tab, setTab] = useState<Tab>("all");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ items: ProductOrder[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [editing, setEditing] = useState<ProductOrder | null | undefined>(undefined);
  const [removing, setRemoving] = useState<ProductOrder | null>(null);

  useEffect(() => {
    let active = true;
    api.list({ status: tab === "all" ? undefined : tab, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((value) => { if (active) { setData(value); setError(null); } })
      .catch((cause: unknown) => { if (active) setError(apiError(cause, t("loadFailed"))); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // The orders belong to the environment in use: reload when it changes.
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
    const order = removing;
    setRemoving(null);
    await run(order.id, () => api.remove(order.id), t("removed"));
  }

  function saved() {
    setEditing(undefined);
    toast.success(t("saved"));
    reload();
  }

  function status(order: ProductOrder) {
    if (order.status === "invoiced") return <Badge variant="accent">{t("status.invoiced")}</Badge>;
    if (order.status === "declined") return <Badge variant="gray">{t("status.declined")}</Badge>;
    if (order.status === "accepted") return <Badge variant="info">{t("status.accepted")}</Badge>;
    return <Badge variant="warn">{t("status.open")}</Badge>;
  }

  const columns: Column<ProductOrder>[] = [
    {
      id: "order", header: t("columns.order"), primary: true,
      cell: (o) => (
        <span className="flex flex-col">
          <span className="font-medium text-text">{t("number", { number: o.number })} · {o.customer.name}</span>
          <span className="line-clamp-1 text-[13px] text-text-3">{o.items.map((item) => `${String(item.quantity).replace(".", ",")} × ${item.description}`).join(" · ")}</span>
          {(o.salespersonName || o.paymentTerms) && <span className="text-[13px] text-text-3">{[o.salespersonName && t("soldBy", { name: o.salespersonName }), o.paymentTerms].filter(Boolean).join(" · ")}</span>}
        </span>
      ),
    },
    { id: "total", header: t("columns.total"), align: "right", cell: (o) => <span className="tabular-nums text-text">{formatBrl(o.totalCents, locale)}</span> },
    { id: "delivery", header: t("columns.delivery"), hideOnMobile: true, cell: (o) => <span className="tabular-nums text-[13px] text-text-2">{o.deliveryDate ? formatDate(day(o.deliveryDate), locale) : t("noDelivery")}</span> },
    { id: "status", header: t("columns.status"), cell: status },
    {
      id: "actions", header: t("columns.actions"), action: true, align: "right",
      cell: (o) => {
        const label = { number: o.number };
        if (o.status === "invoiced") {
          return o.nfeDocumentId ? <Link href={`/app/nfe/${encodeURIComponent(o.nfeDocumentId)}`} className="btn btn-ghost"><FileText size={15} aria-hidden /> {t("viewNote")}</Link> : null;
        }
        return (
          <span className="flex flex-wrap justify-end gap-1">
            {canEdit && o.status !== "declined" && (
              <>
                <Link href={noteHref(o, "nfe")} className="btn btn-secondary" aria-label={t("issueNfeFor", label)}><FileText size={15} aria-hidden /> {t("issueNfe")}</Link>
                <Link href={noteHref(o, "nfce")} className="btn btn-secondary" aria-label={t("issueNfceFor", label)}><Receipt size={15} aria-hidden /> {t("issueNfce")}</Link>
              </>
            )}
            {canEdit && o.status === "open" && (
              <>
                <Button variant="ghost" disabled={busy === o.id} onClick={() => setEditing(o)} aria-label={t("editFor", label)}><Pencil size={15} aria-hidden /> {t("edit")}</Button>
                <Button variant="ghost" disabled={busy === o.id} onClick={() => void run(o.id, () => api.setStatus(o.id, "accepted"), t("accepted"))} aria-label={t("acceptFor", label)}><Check size={15} aria-hidden /> {t("accept")}</Button>
                <Button variant="ghost" disabled={busy === o.id} onClick={() => void run(o.id, () => api.setStatus(o.id, "declined"), t("declined"))} aria-label={t("declineFor", label)}><X size={15} aria-hidden /> {t("decline")}</Button>
              </>
            )}
            {canEdit && o.status !== "open" && (
              <Button variant="ghost" disabled={busy === o.id} onClick={() => void run(o.id, () => api.setStatus(o.id, "open"), t("reopened"))} aria-label={t("reopenFor", label)}><RotateCcw size={15} aria-hidden /> {t("reopen")}</Button>
            )}
            {canEdit && (
              <Button variant="ghost" disabled={busy === o.id} onClick={() => setRemoving(o)} aria-label={t("removeFor", label)}><Trash2 size={15} aria-hidden /> {t("remove")}</Button>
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
        <EmptyState icon={ShoppingBag} title={t(`empty.${tab}`)} description={t("empty.body")} />
      ) : (
        <div role="tabpanel" className="flex flex-col gap-3">
          <DataTable columns={columns} rows={rows} rowKey={(o) => o.id} caption={t("title")} />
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

      {canEdit && editing !== undefined && <OrderForm key={editing?.id ?? "new"} open order={editing} companies={companies} onClose={() => setEditing(undefined)} onSaved={saved} />}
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
