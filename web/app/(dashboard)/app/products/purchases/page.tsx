"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { ProductImportModal } from "@/components/products/product-import-modal";
import { PurchaseNoteAnswerModal } from "@/components/products/purchase-note-answer-modal";
import { PurchaseNoteEventsModal } from "@/components/products/purchase-note-events-modal";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, purchaseNotes } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import type { Company, ProductImportResult, PurchaseNote, PurchaseNotePage } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/**
 * Notas de compra: the NF-e the SEFAZ has for the company's CNPJ. Reading the list sends nothing to the
 * supplier; "Baixar XML completo" registers the Ciência da Operação, and only "Importar para produtos",
 * after the preview, saves anything into the products or the stock.
 */
const DAY_MS = 86_400_000;
/** The recipient answers a note within 90 days of its authorization (Ajuste SINIEF 14/2026). */
const ANSWER_DAYS = 90;
const DEADLINE_WARN_DAYS = 15;

/** Until when the company can answer an authorized note; null when there is nothing to answer. */
function answerDeadline(note: PurchaseNote): Date | null {
  if (note.status !== "authorized" || note.manifestation || !note.issuedAt) return null;
  return new Date(new Date(note.issuedAt).getTime() + ANSWER_DAYS * DAY_MS);
}

/** Today in São Paulo, as YYYY-MM-DD. */
function today(): string {
  return new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
}

function monthStart(): string {
  return `${today().slice(0, 8)}01`;
}

export default function PurchaseNotesPage() {
  const t = useTranslations("Products.purchases");
  const tp = useTranslations("Products");
  const tc = useTranslations("Common");
  const apiError = useApiErrorText();
  const locale = useLocale();
  const { can, fiscalEnvironment } = useAuth();
  const canAct = can("nfe.documents.issue");
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const money = (value: string) => new Intl.NumberFormat(tag, { style: "currency", currency: "BRL" }).format(Number(value));
  const when = (value: string) => new Intl.DateTimeFormat(tag, { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
  const day = (value: string | null) => (value ? new Intl.DateTimeFormat(tag, { dateStyle: "short" }).format(new Date(value)) : "—");

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [data, setData] = useState<PurchaseNotePage | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [busyNote, setBusyNote] = useState<string | null>(null);
  const [importing, setImporting] = useState<PurchaseNote | null>(null);
  const [answering, setAnswering] = useState<PurchaseNote | null>(null);
  const [viewingEvents, setViewingEvents] = useState<PurchaseNote | null>(null);
  const [marked, setMarked] = useState<Set<string>>(() => new Set());
  const [zipFrom, setZipFrom] = useState(() => monthStart());
  const [zipTo, setZipTo] = useState(() => today());
  const [zipping, setZipping] = useState(false);
  const [confirmQueue, setConfirmQueue] = useState(false);
  const [queueing, setQueueing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment]);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!companyId) return;
    try {
      const result = await purchaseNotes.list(companyId, page, signal);
      if (!signal?.aborted) { setData(result); setError(null); }
    } catch (cause) { if (!signal?.aborted) { setData(null); setError(apiError(cause, t("loadFailed"))); } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, page]);

  useEffect(() => {
    const controller = new AbortController();
    // Loading on mount and on a change of company or page: the state is set after the answer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function syncNow() {
    setSyncing(true); setNotice(null); setError(null);
    try {
      const outcome = await purchaseNotes.sync(companyId);
      if (outcome.waited && outcome.state.nextAllowedAt) setNotice(t("sync.waiting", { time: when(outcome.state.nextAllowedAt) }));
      else if (outcome.state.lastResult === "unavailable") setNotice(t("sync.unavailable"));
      else setNotice(t("sync.done", { count: outcome.received }));
      await load();
    } catch (cause) { setError(apiError(cause, t("sync.failed"))); }
    finally { setSyncing(false); }
  }

  async function toggleAuto(autoSync: boolean) {
    setError(null);
    try {
      const sync = await purchaseNotes.setAutoSync(companyId, autoSync);
      setData((current) => (current ? { ...current, sync } : current));
    } catch (cause) { setError(apiError(cause, t("auto.failed"))); }
  }

  async function toggleAutoXml(autoRequestXml: boolean) {
    setError(null);
    try {
      const sync = await purchaseNotes.setAutoRequestXml(companyId, autoRequestXml);
      setData((current) => (current ? { ...current, sync } : current));
    } catch (cause) { setError(apiError(cause, t("auto.failed"))); }
  }

  async function queueMarked() {
    setQueueing(true); setError(null); setNotice(null);
    try {
      const outcome = await purchaseNotes.queueXml(companyId, [...marked]);
      setNotice(t("queue.done", { queued: outcome.queued, skipped: outcome.skipped }));
      setConfirmQueue(false); setMarked(new Set());
      await load();
    } catch (cause) { setError(apiError(cause, t("queue.failed"))); }
    finally { setQueueing(false); }
  }

  async function fullXml(note: PurchaseNote) {
    setBusyNote(note.id); setNotice(null); setError(null);
    try {
      const outcome = await purchaseNotes.requestXml(companyId, note.id);
      setNotice(outcome.pending ? t("xml.pending") : t("xml.ready", { issuer: note.issuerName }));
      await load();
    } catch (cause) { setError(apiError(cause, t("xml.failed"))); }
    finally { setBusyNote(null); }
  }

  async function downloadXml(note: PurchaseNote) {
    setError(null);
    try { saveBlob(await purchaseNotes.xml(companyId, note.id), `${note.accessKey}.xml`); }
    catch (cause) { setError(apiError(cause, t("xml.failed"))); }
  }

  function toggleMark(note: PurchaseNote, on: boolean) {
    setMarked((current) => {
      const next = new Set(current);
      if (on) next.add(note.id); else next.delete(note.id);
      return next;
    });
  }

  async function downloadZip() {
    setZipping(true); setError(null); setNotice(null);
    const ids = [...marked];
    try {
      const blob = await purchaseNotes.zip(companyId, ids.length > 0 ? { ids } : { from: zipFrom, to: zipTo });
      saveBlob(blob, ids.length > 0 ? `notas-de-compra-${ids.length}.zip` : `notas-de-compra-${zipFrom}-a-${zipTo}.zip`);
    } catch (cause) { setError(apiError(cause, t("zip.failed"))); }
    finally { setZipping(false); }
  }

  async function imported(result: ProductImportResult) {
    setImporting(null);
    setNotice(tp("import.done", { created: result.totals.created, updated: result.totals.updated }));
    await load();
  }

  async function answered(note: PurchaseNote) {
    setAnswering(null);
    setNotice(t(`answer.done.${note.manifestation ?? "confirmed"}`, { issuer: note.issuerName }));
    await load();
  }

  const answer = (note: PurchaseNote) => {
    if (note.manifestation) return <Badge variant={note.manifestation === "confirmed" ? "accent" : "warn"}>{t(`answer.badge.${note.manifestation}`)}</Badge>;
    const deadline = answerDeadline(note);
    if (!deadline) return null;
    const left = Math.ceil((deadline.getTime() - Date.now()) / DAY_MS);
    if (left < 0) return <Badge variant="danger">{t("deadline.passed")}</Badge>;
    return <Badge variant={left <= DEADLINE_WARN_DAYS ? "warn" : "gray"}>{t("deadline.until", { date: day(deadline.toISOString()) })}</Badge>;
  };

  const status = (note: PurchaseNote) => {
    if (note.status === "cancelled") return <Badge variant="danger">{t("status.cancelled")}</Badge>;
    if (note.status === "denied") return <Badge variant="warn">{t("status.denied")}</Badge>;
    if (note.importedAt) return <Badge variant="accent">{t("status.imported")}</Badge>;
    if (note.xmlRequestedAt) return <Badge>{t("status.queued")}</Badge>;
    if (!note.hasFullXml && note.xmlRequestError) return <Badge variant="warn" title={note.xmlRequestError}>{t("status.queueFailed")}</Badge>;
    return <Badge>{note.hasFullXml ? t("status.fullXml") : t("status.summary")}</Badge>;
  };

  const columns: Column<PurchaseNote>[] = [
    {
      id: "mark", header: t("columns.mark"),
      cell: (n) => <input type="checkbox" checked={marked.has(n.id)} onChange={(event) => toggleMark(n, event.target.checked)} aria-label={t("zip.markFor", { issuer: n.issuerName })} />,
    },
    { id: "issuer", header: t("columns.issuer"), primary: true, cell: (n) => <span className="font-medium text-text">{n.issuerName}</span> },
    { id: "issuedAt", header: t("columns.issuedAt"), hideOnMobile: true, cell: (n) => <span className="text-[13px] tabular-nums text-text-2">{day(n.issuedAt)}</span> },
    { id: "total", header: t("columns.total"), cell: (n) => <span className="text-[13px] tabular-nums text-text-2">{money(n.totalAmount)}</span> },
    { id: "status", header: t("columns.status"), cell: (n) => <span className="inline-flex flex-wrap gap-1">{status(n)}{answer(n)}</span> },
    {
      id: "actions", header: t("columns.actions"), action: true, align: "right" as const,
      cell: (n: PurchaseNote) => (
        <span className="inline-flex gap-1">
          <Button variant="ghost" onClick={() => setViewingEvents(n)} aria-label={t("events.openFor", { issuer: n.issuerName })}>{t("events.open")}</Button>
          {n.status !== "authorized" ? null : n.hasFullXml ? (
            <>
              <Button variant="ghost" onClick={() => void downloadXml(n)} aria-label={t("xml.downloadFor", { issuer: n.issuerName })}>{t("xml.download")}</Button>
              {canAct && <Button variant="ghost" onClick={() => { setNotice(null); setImporting(n); }} aria-label={t("import.openFor", { issuer: n.issuerName })}>{t("import.open")}</Button>}
              {canAct && <Link href={`/app/nfe/new?purchaseReturn=${encodeURIComponent(n.id)}&company=${encodeURIComponent(companyId)}`} className="btn btn-ghost" aria-label={t("returnToSupplier.openFor", { issuer: n.issuerName })}>{t("returnToSupplier.open")}</Link>}
            </>
          ) : canAct && !n.xmlRequestedAt ? (
            <Button variant="ghost" loading={busyNote === n.id} onClick={() => void fullXml(n)} aria-label={t("xml.requestFor", { issuer: n.issuerName })}>{t("xml.request")}</Button>
          ) : null}
          {canAct && n.status === "authorized" && !n.manifestation && (
            <Button variant="ghost" onClick={() => { setNotice(null); setAnswering(n); }} aria-label={t("answer.openFor", { issuer: n.issuerName })}>{t("answer.open")}</Button>
          )}
        </span>
      ),
    },
  ];

  const sync = data?.sync;
  const loading = companies === null || (companyId !== "" && data === null && error === null);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={companyId ? (
          <>
            <Link href="/app/products" className="btn btn-secondary"><ArrowLeft size={16} aria-hidden /> {t("back")}</Link>
            <Link href="/app/products/freight" className="btn btn-secondary">{t("freight")}</Link>
            {canAct && <Button onClick={() => void syncNow()} loading={syncing}><RefreshCw size={16} aria-hidden /> {t("sync.button")}</Button>}
          </>
        ) : undefined}
      />

      {companies && companies.length > 1 && (
        <Field label={tp("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setData(null); setNotice(null); setPage(1); setMarked(new Set()); setCompanyId(event.target.value); }}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      <p className="text-[13px] text-text-3">{t("awarenessHint")}</p>

      {sync && (
        <div className="flex flex-col gap-1 text-[13px] text-text-2">
          <label className="flex items-center gap-2 text-text">
            <input type="checkbox" checked={sync.autoSync} disabled={!canAct} onChange={(event) => void toggleAuto(event.target.checked)} />
            {t("auto.label")}
          </label>
          <p className="text-text-3">{t("auto.hint")}</p>
          <label className="mt-2 flex items-center gap-2 text-text">
            <input type="checkbox" checked={sync.autoRequestXml} disabled={!canAct} onChange={(event) => void toggleAutoXml(event.target.checked)} />
            {t("autoXml.label")}
          </label>
          <p className="text-text-3">{t("autoXml.hint")}</p>
          {sync.lastSyncedAt && <p>{t("sync.last", { time: when(sync.lastSyncedAt) })}</p>}
          {sync.nextAllowedAt && new Date(sync.nextAllowedAt) > new Date() && <p>{t("sync.nextAllowed", { time: when(sync.nextAllowedAt) })}</p>}
        </div>
      )}

      {companyId && (
        <div className="flex flex-wrap items-end gap-3 text-[13px]">
          {marked.size === 0 ? (
            <>
              <label className="flex flex-col gap-1"><span className="text-text-3">{t("zip.from")}</span><Input type="date" value={zipFrom} max={zipTo} onChange={(event) => setZipFrom(event.target.value)} /></label>
              <label className="flex flex-col gap-1"><span className="text-text-3">{t("zip.to")}</span><Input type="date" value={zipTo} min={zipFrom} onChange={(event) => setZipTo(event.target.value)} /></label>
            </>
          ) : (
            <Button variant="ghost" onClick={() => setMarked(new Set())}>{t("zip.clear")}</Button>
          )}
          <Button variant="secondary" loading={zipping} disabled={marked.size === 0 && (!zipFrom || !zipTo)} onClick={() => void downloadZip()}>
            <Download size={16} aria-hidden /> {marked.size > 0 ? t("zip.marked", { count: marked.size }) : t("zip.period")}
          </Button>
          {canAct && marked.size > 0 && (
            <Button variant="secondary" onClick={() => setConfirmQueue(true)}>{t("queue.button", { count: marked.size })}</Button>
          )}
          <p className="basis-full text-text-3">{t("zip.hint")}</p>
        </div>
      )}

      {confirmQueue && marked.size > 0 && (
        <div role="group" aria-label={t("queue.confirmLabel")} className="banner flex flex-col gap-2">
          <p>{t("queue.confirm", { count: marked.size })}</p>
          <span className="flex gap-2">
            <Button loading={queueing} onClick={() => void queueMarked()}>{t("queue.send")}</Button>
            <Button variant="ghost" onClick={() => setConfirmQueue(false)}>{t("queue.cancel")}</Button>
          </span>
        </div>
      )}

      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {notice && <p role="status" className="banner banner-ok">{notice}</p>}

      {loading ? <DataTableSkeleton label={tc("loading")} /> : data && data.items.length === 0 ? (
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

      {answering && (
        <PurchaseNoteAnswerModal companyId={companyId} note={answering} onClose={() => setAnswering(null)} onAnswered={(note) => void answered(note)} />
      )}

      {viewingEvents && (
        <PurchaseNoteEventsModal companyId={companyId} note={viewingEvents} onClose={() => setViewingEvents(null)} />
      )}

      {importing && (
        <ProductImportModal
          open
          companyId={companyId}
          mode="xml"
          onClose={() => setImporting(null)}
          onSaved={(result) => void imported(result)}
          source={{
            label: t("import.source", { issuer: importing.issuerName, total: money(importing.totalAmount) }),
            send: (markupPercent, dryRun, addToStock) => purchaseNotes.importToProducts(companyId, importing.id, markupPercent, dryRun, addToStock),
          }}
        />
      )}
    </div>
  );
}
