"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Copy, FileText, RotateCcw, Store, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { companies as companiesApi, onlineStore as api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/i18n-helpers";
import { unmatchedItems, type OnlineOrder, type OnlineOrderStatus, type OnlineStoreConnection } from "@/lib/online-store";
import { formatBrl } from "@/lib/platform-admin";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const TABS = ["pending", "invoiced", "ignored"] as const;

/** Loja virtual: the Nuvemshop store's paid orders, each one tap away from its NF-e. */
export default function OnlineStorePage() {
  const t = useTranslations("OnlineStore");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const canIssue = can("nfe.documents.issue");
  const canManage = can("integrations.manage");

  const [tab, setTab] = useState<OnlineOrderStatus>("pending");
  /** The orders of one tab; another tab shows the loading state until its own list comes. */
  const [loaded, setLoaded] = useState<{ key: string; list: OnlineOrder[] } | null>(null);
  const [connections, setConnections] = useState<OnlineStoreConnection[] | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ companyId: "", storeId: "", accessToken: "", appSecret: "" });
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const key = `${tab}-${fiscalEnvironment}`;
    api.orders(tab, controller.signal)
      .then((list) => { if (!controller.signal.aborted) { setLoaded({ key, list }); setError(null); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setLoaded({ key, list: [] }); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on tab, environment or a change
  }, [tab, fiscalEnvironment, revision]);

  useEffect(() => {
    const controller = new AbortController();
    api.connections(controller.signal)
      .then((list) => { if (!controller.signal.aborted) setConnections(list); })
      .catch(() => { if (!controller.signal.aborted) setConnections([]); });
    companiesApi.list({ limit: 100 })
      .then((page) => { if (!controller.signal.aborted) { setCompanies(page.items); setForm((current) => ({ ...current, companyId: current.companyId || page.items[0]?.id || "" })); } })
      .catch(() => undefined);
    return () => controller.abort();
  }, [fiscalEnvironment, revision]);

  const orders = loaded && loaded.key === `${tab}-${fiscalEnvironment}` ? loaded.list : null;
  const companyName = (id: string) => { const c = companies.find((item) => item.id === id); return c ? c.tradeName || c.legalName : ""; };

  async function connect() {
    setConnecting(true); setError(null);
    try {
      await api.connect({ ...form, storeId: form.storeId.trim() });
      setForm((current) => ({ ...current, storeId: "", accessToken: "", appSecret: "" }));
      setNotice(t("connected"));
      setRevision((n) => n + 1);
    } catch (cause) { setError(apiError(cause, t("connectFailed"))); }
    finally { setConnecting(false); }
  }

  async function run(id: string, action: () => Promise<unknown>, done: string) {
    setBusy(id); setError(null);
    try { await action(); setNotice(done); setRevision((n) => n + 1); }
    catch (cause) { setError(apiError(cause, t("failed"))); }
    finally { setBusy(null); }
  }

  const columns: Column<OnlineOrder>[] = [
    {
      id: "order", header: t("columns.order"), primary: true,
      cell: (o) => (
        <span className="flex flex-col">
          <span className="font-medium text-text">{t("number", { number: o.externalNumber ?? o.externalId })} · {o.customer.name}</span>
          <span className="line-clamp-1 text-[13px] text-text-3">{o.items.map((item) => `${String(item.quantity).replace(".", ",")} × ${item.description}`).join(" · ")}</span>
          {o.status === "pending" && unmatchedItems(o).length > 0 && <span className="text-[12.5px] text-warn">{t("unmatched", { count: unmatchedItems(o).length })}</span>}
        </span>
      ),
    },
    { id: "total", header: t("columns.total"), align: "right", cell: (o) => <span className="tabular-nums text-text">{formatBrl(o.totalCents, locale)}</span> },
    { id: "paid", header: t("columns.paid"), hideOnMobile: true, cell: (o) => <span className="text-[13px] text-text-2">{formatDate(o.paidAt ?? o.createdAt, locale)}</span> },
    {
      id: "actions", header: t("columns.actions"), action: true, align: "right",
      cell: (o) => {
        if (o.status === "invoiced") return o.nfeDocumentId ? <Link href={`/app/nfe/${encodeURIComponent(o.nfeDocumentId)}`} className="btn btn-ghost"><FileText size={15} aria-hidden /> {t("viewNote")}</Link> : null;
        if (!canIssue) return null;
        return (
          <span className="flex flex-wrap justify-end gap-1">
            {o.status === "pending" && <Link href={`/app/nfe/new?type=nfe&online=${encodeURIComponent(o.id)}`} className="btn btn-secondary" aria-label={t("issueFor", { number: o.externalNumber ?? o.externalId })}><FileText size={15} aria-hidden /> {t("issue")}</Link>}
            {o.status === "pending"
              ? <Button variant="ghost" disabled={busy === o.id} onClick={() => void run(o.id, () => api.setStatus(o.id, "ignored"), t("ignored"))} aria-label={t("ignoreFor", { number: o.externalNumber ?? o.externalId })}><X size={15} aria-hidden /> {t("ignore")}</Button>
              : <Button variant="ghost" disabled={busy === o.id} onClick={() => void run(o.id, () => api.setStatus(o.id, "pending"), t("restored"))} aria-label={t("restoreFor", { number: o.externalNumber ?? o.externalId })}><RotateCcw size={15} aria-hidden /> {t("restore")}</Button>}
          </span>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {notice && <p role="status" className="banner banner-ok">{notice}</p>}

      <Card className="flex flex-col gap-4 p-5">
        <h2 className="text-[15px] font-medium text-text">{t("store.title")}</h2>
        {connections === null ? <p className="text-[13px] text-text-3">{tc("loading")}</p> : connections.length === 0 ? <p className="text-[13px] text-text-3">{t("store.none")}</p> : (
          <ul className="flex flex-col gap-3">
            {connections.map((connection) => (
              <li key={connection.id} className="flex flex-col gap-1 text-[13px] text-text-2" data-testid="store-connection">
                <span className="text-text">{t("store.line", { store: connection.storeId, company: companyName(connection.companyId) })}</span>
                <span>{connection.lastEventAt ? t("store.lastEvent", { date: formatDate(connection.lastEventAt, locale) }) : t("store.noEvent")}</span>
                {connection.webhookUrl
                  ? <span className="flex flex-wrap items-center gap-2"><code className="break-all text-[12px]">{connection.webhookUrl}</code><Button variant="ghost" onClick={() => void navigator.clipboard?.writeText(connection.webhookUrl ?? "")} aria-label={t("store.copy")}><Copy size={14} aria-hidden /></Button></span>
                  : <span className="text-warn">{t("store.noUrl")}</span>}
                {canManage && <span><Button variant="ghost" disabled={busy === connection.id} onClick={() => void run(connection.id, () => api.disconnect(connection.id), t("disconnected"))}>{t("store.disconnect")}</Button></span>}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <details>
            <summary className="cursor-pointer text-[13px] text-text-2">{t("store.connect")}</summary>
            <div className="mt-3 flex flex-col gap-3">
              <p className="text-[12.5px] text-text-3">{t("store.howTo")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {companies.length > 1 && (
                  <Field label={t("store.company")}>
                    {(c) => <Select {...c} value={form.companyId} onChange={(event) => setForm({ ...form, companyId: event.target.value })}>{companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}</Select>}
                  </Field>
                )}
                <Field label={t("store.storeId")}>{(c) => <Input {...c} inputMode="numeric" value={form.storeId} onChange={(event) => setForm({ ...form, storeId: event.target.value.replace(/\D/g, "") })} />}</Field>
                <Field label={t("store.accessToken")}>{(c) => <Input {...c} type="password" autoComplete="off" value={form.accessToken} onChange={(event) => setForm({ ...form, accessToken: event.target.value })} />}</Field>
                <Field label={t("store.appSecret")}>{(c) => <Input {...c} type="password" autoComplete="off" value={form.appSecret} onChange={(event) => setForm({ ...form, appSecret: event.target.value })} />}</Field>
              </div>
              <div><Button onClick={() => void connect()} loading={connecting} disabled={!form.companyId || !form.storeId || form.accessToken.trim().length < 10 || form.appSecret.trim().length < 10}>{t("store.save")}</Button></div>
            </div>
          </details>
        )}
      </Card>

      <div role="tablist" aria-label={t("tabs")} className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={tab === key ? "-mb-px border-b-2 border-accent px-3 py-2 text-[14px] font-medium text-text" : "-mb-px border-b-2 border-transparent px-3 py-2 text-[14px] text-text-3 hover:text-text"}>
            {t(`tab.${key}`)}
          </button>
        ))}
      </div>
      {orders === null ? <DataTableSkeleton label={tc("loading")} /> : orders.length === 0 ? (
        <EmptyState icon={Store} title={t(`empty.${tab}`)} description={t("empty.body")} />
      ) : (
        <div role="tabpanel"><DataTable columns={columns} rows={orders} rowKey={(o) => o.id} caption={t("title")} /></div>
      )}
      <p className="text-[12.5px] text-text-4">{t("footnote")}</p>
      {tab === "pending" && orders && orders.some((o) => o.status === "pending") && <Badge variant="info">{t("pendingCount", { count: orders.length })}</Badge>}
    </div>
  );
}
