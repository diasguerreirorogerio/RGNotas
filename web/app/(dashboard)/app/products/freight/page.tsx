"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, freightNotes } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import type { Company, FreightFilter, FreightNote, FreightNotePage } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

function formatTaxId(value: string): string {
  return /^\d{14}$/.test(value) ? value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : value;
}

/**
 * CT-e de frete: the CT-e the Ambiente Nacional distributes to the company (as taker, sender,
 * recipient, shipper or receiver). The list reads only what is stored; "Buscar agora" asks the
 * SEFAZ, at most once an hour after it says there is nothing new.
 */
export default function FreightNotesPage() {
  const t = useTranslations("Freight");
  const apiError = useApiErrorText();
  const locale = useLocale();
  const { can, fiscalEnvironment } = useAuth();
  const allowed = can("nfe.documents.view");
  const canAct = can("nfe.documents.issue") || can("nfse.invoices.issue");
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const day = (value: string | null) => (value ? new Intl.DateTimeFormat(tag, { dateStyle: "short" }).format(new Date(value)) : "—");
  const time = (value: string) => new Intl.DateTimeFormat(tag, { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
  const money = (value: string) => new Intl.NumberFormat(tag, { style: "currency", currency: "BRL" }).format(Number(value));

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [filter, setFilter] = useState<FreightFilter>({});
  const [page, setPage] = useState(1);
  const [data, setData] = useState<FreightNotePage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [savingAuto, setSavingAuto] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment, allowed]);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!companyId) return;
    try {
      const list = await freightNotes.list(companyId, filter, page, signal);
      if (!signal?.aborted) { setData(list); setError(null); }
    } catch (cause) { if (!signal?.aborted) { setData(null); setError(apiError(cause, t("loadFailed"))); } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, filter, page]);

  useEffect(() => {
    const controller = new AbortController();
    // Loads on mount and on each change of company, filter or page; the state is set after the answer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const change = (patch: Partial<FreightFilter>) => { setPage(1); setFilter((current) => ({ ...current, ...patch })); };

  async function syncNow() {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const outcome = await freightNotes.sync(companyId);
      if (outcome.waited && outcome.state.nextAllowedAt) setNotice(t("sync.waiting", { time: time(outcome.state.nextAllowedAt) }));
      else if (outcome.state.lastResult === "unavailable") setNotice(t("sync.unavailable"));
      else if (outcome.state.lastResult === "rejected" || outcome.state.lastResult === "throttled") setNotice(t("sync.stopped", { reason: outcome.state.lastMessage ?? "" }));
      else setNotice(t("sync.done", { count: outcome.received }));
      await load();
    } catch (cause) { setError(apiError(cause, t("sync.failed"))); }
    finally { setSyncing(false); }
  }

  async function toggleAuto(next: boolean) {
    setSavingAuto(true);
    setError(null);
    try {
      const state = await freightNotes.setAutoSync(companyId, next);
      setData((current) => (current ? { ...current, sync: state } : current));
    } catch (cause) { setError(apiError(cause, t("auto.failed"))); }
    finally { setSavingAuto(false); }
  }

  async function download(blob: Promise<Blob>, name: string) {
    setError(null);
    try { saveBlob(await blob, name); }
    catch (cause) { setError(apiError(cause, t("xmlFailed"))); }
  }

  const columns: Column<FreightNote>[] = [
    { id: "issued", header: t("columns.issued"), cell: (n) => <span className="text-[13px] tabular-nums text-text-2">{day(n.issuedAt)}</span> },
    {
      id: "carrier", header: t("columns.carrier"), primary: true,
      cell: (n) => (
        <span className="flex flex-col">
          <span className="font-medium text-text">{n.issuerName || formatTaxId(n.issuerTaxId)}</span>
          <span className="text-[13px] text-text-3">{t("number", { number: n.number, series: n.series })} · {formatTaxId(n.issuerTaxId)}</span>
        </span>
      ),
    },
    { id: "route", header: t("columns.route"), hideOnMobile: true, cell: (n) => <span className="text-[13px] text-text-2">{n.origin ?? "—"} → {n.destination ?? "—"}</span> },
    {
      id: "taker", header: t("columns.taker"), hideOnMobile: true,
      cell: (n) => <span className="text-[13px] text-text-2">{n.companyIsTaker ? t("taker.company") : n.takerRole ? t(`taker.${n.takerRole}`) : "—"}</span>,
    },
    { id: "amount", header: t("columns.amount"), align: "right" as const, cell: (n) => <span className="tabular-nums">{money(n.amount)}</span> },
    {
      id: "status", header: t("columns.status"),
      cell: (n) => (
        <span className="flex flex-col gap-1">
          {n.status === "cancelled" ? <Badge variant="danger">{t("status.cancelled")}</Badge> : <Badge variant="gray">{t("status.authorized")}</Badge>}
          {n.events.map((event) => (
            <button key={event.id} type="button" className="text-left text-[12px] text-text-3 underline" onClick={() => void download(freightNotes.eventXml(companyId, event.id), `${n.accessKey}-${event.eventType}.xml`)} aria-label={t("eventXmlFor", { event: event.description })}>
              {event.description} · {day(event.occurredAt)}
            </button>
          ))}
        </span>
      ),
    },
    {
      id: "actions", header: t("columns.actions"), action: true, align: "right" as const,
      cell: (n) => <Button variant="ghost" onClick={() => void download(freightNotes.xml(companyId, n.id), `${n.accessKey}-procCTe.xml`)} aria-label={t("xmlFor", { number: n.number })}>{t("xml")}</Button>,
    },
  ];

  if (!allowed) return <EmptyState title={t("title")} description={t("noPermission")} />;

  const loading = companies === null || (companyId !== "" && data === null && error === null);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const sync = data?.sync;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <>
            <Link href="/app/products/purchases" className="btn btn-secondary"><ArrowLeft size={16} aria-hidden /> {t("back")}</Link>
            {companyId && canAct && <Button onClick={() => void syncNow()} loading={syncing}><RefreshCw size={16} aria-hidden /> {t("sync.button")}</Button>}
          </>
        }
      />

      {companies && companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setData(null); setNotice(null); setPage(1); setCompanyId(event.target.value); }}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      {sync && (
        <div className="flex flex-col gap-2 text-[13px] text-text-2">
          {sync.lastSyncedAt && <span>{t("sync.last", { time: time(sync.lastSyncedAt) })}</span>}
          {canAct && (
            <label className="flex items-start gap-2 text-text">
              <input type="checkbox" className="mt-0.5" checked={sync.autoSync} disabled={savingAuto} onChange={(e) => void toggleAuto(e.target.checked)} />
              <span>{t("auto.label")}<span className="block text-text-3">{t("auto.hint")}</span></span>
            </label>
          )}
        </div>
      )}

      {companyId && (
        <div className="flex flex-wrap items-end gap-3 text-[13px]">
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.from")}</span><Input type="date" value={filter.from ?? ""} max={filter.to} onChange={(e) => change({ from: e.target.value || undefined })} /></label>
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.to")}</span><Input type="date" value={filter.to ?? ""} min={filter.from} onChange={(e) => change({ to: e.target.value || undefined })} /></label>
          <label className="flex items-center gap-2 text-text"><input type="checkbox" checked={filter.takerOnly === true} onChange={(e) => change({ takerOnly: e.target.checked || undefined })} />{t("filters.takerOnly")}</label>
        </div>
      )}

      {notice && <p role="status" className="banner banner-ok">{notice}</p>}
      {error && <p role="alert" className="banner banner-danger">{error}</p>}

      {loading ? <DataTableSkeleton label={t("loading")} /> : data && data.items.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.description")} />
      ) : data ? (
        <>
          <DataTable columns={columns} rows={data.items} rowKey={(n) => n.id} caption={t("title")} />
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 text-[13px]">
              <Button variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("previous")}</Button>
              <span className="tabular-nums">{t("page", { page, pages })}</span>
              <Button variant="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t("next")}</Button>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
