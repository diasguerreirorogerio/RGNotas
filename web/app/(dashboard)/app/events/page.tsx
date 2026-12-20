"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, fiscalEvents, freightNotes, purchaseNotes, receivedNfse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import type { Company, FiscalEvent, FiscalEventFilter, FiscalEventPage, FiscalEventSummary } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";
import { documentHref } from "@/lib/fiscal-events";
import { SearchHealth } from "@/components/events/search-health";

/** The event types people look for most, offered in the filter; the list shows any other too. */
const COMMON_TYPES = ["110111", "110110", "210210", "210200", "210220", "210240", "110130", "110192"] as const;
const TYPING_PAUSE_MS = 300;

/**
 * Painel de eventos: what happened to the company's notes, issued or received, in one list, with
 * counters for what asks for something. Reading it sends nothing to the SEFAZ.
 */
export default function FiscalEventsPage() {
  const t = useTranslations("FiscalEvents");
  const router = useRouter();
  // The daily e-mail links here with its company already chosen.
  const wanted = useSearchParams().get("company");
  const apiError = useApiErrorText();
  const locale = useLocale();
  const { can, fiscalEnvironment } = useAuth();
  const allowed = can("nfe.documents.view") || can("nfse.invoices.view");
  const canChange = can("nfe.documents.issue") || can("nfse.invoices.issue");
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const when = (value: string | null) => (value ? new Intl.DateTimeFormat(tag, { dateStyle: "short", timeStyle: "short" }).format(new Date(value)) : "—");

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [filter, setFilter] = useState<FiscalEventFilter>({});
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<FiscalEventPage | null>(null);
  const [summary, setSummary] = useState<(FiscalEventSummary & { digest?: boolean }) | null>(null);
  const [savingDigest, setSavingDigest] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list.find((company) => company.id === wanted)?.id || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment, allowed]);

  // The search waits for a pause in the typing before it asks the API.
  useEffect(() => {
    const timer = setTimeout(() => { setPage(1); setFilter((current) => ({ ...current, q: search.trim() || undefined })); }, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!companyId) return;
    try {
      const [list, counters] = await Promise.all([fiscalEvents.list(companyId, filter, page, signal), fiscalEvents.summary(companyId, signal)]);
      if (!signal?.aborted) { setData(list); setSummary(counters); setError(null); }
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

  const change = (patch: Partial<FiscalEventFilter>) => { setPage(1); setFilter((current) => ({ ...current, ...patch })); };

  async function downloadXml(event: FiscalEvent) {
    if (!event.eventXmlId) return;
    setError(null);
    try {
      const xml = event.source === "received_nfse" ? receivedNfse.xml(companyId, event.eventXmlId) : event.source === "received_cte" ? freightNotes.eventXml(companyId, event.eventXmlId) : purchaseNotes.eventXml(companyId, event.eventXmlId);
      saveBlob(await xml, `${event.accessKey ?? "evento"}-${event.eventType}.xml`);
    }
    catch (cause) { setError(apiError(cause, t("xmlFailed"))); }
  }

  const status = (event: FiscalEvent) => {
    if (event.status === "rejected") return <Badge variant="danger">{t("status.rejected")}</Badge>;
    if (event.status === "pending") return <Badge variant="warn">{t("status.pending")}</Badge>;
    return <Badge>{t("status.registered")}</Badge>;
  };

  const columns: Column<FiscalEvent>[] = [
    { id: "when", header: t("columns.when"), cell: (e) => <span className="text-[13px] tabular-nums text-text-2">{when(e.occurredAt)}</span> },
    {
      id: "event", header: t("columns.event"), primary: true,
      cell: (e) => (
        <span className="flex flex-col">
          <span className="font-medium text-text">{e.description} <span className="text-text-3">({e.eventType})</span></span>
          {e.detail && <span className="text-[13px] text-text-2">{e.detail}</span>}
        </span>
      ),
    },
    { id: "direction", header: t("columns.direction"), hideOnMobile: true, cell: (e) => <span className="text-[13px] text-text-2">{t(`direction.${e.direction}`)} · {t(`model.${e.model}`)}</span> },
    {
      id: "note", header: t("columns.note"), hideOnMobile: true,
      cell: (e) => {
        const href = documentHref(e);
        const label = e.documentNumber ? t("note", { number: e.documentNumber }) : "—";
        return href ? <Link href={href} className="text-[13px] underline">{label}</Link> : <span className="text-[13px]">{label}</span>;
      },
    },
    { id: "counterpart", header: t("columns.counterpart"), cell: (e) => <span className="text-[13px] text-text-2">{e.counterpartName ?? e.counterpartTaxId ?? "—"}</span> },
    { id: "status", header: t("columns.status"), cell: status },
    {
      id: "actions", header: t("columns.actions"), action: true, align: "right" as const,
      cell: (e) => e.eventXmlId ? <Button variant="ghost" onClick={() => void downloadXml(e)} aria-label={t("xmlFor", { event: e.description })}>{t("xml")}</Button> : null,
    },
  ];

  async function toggleDigest(next: boolean) {
    setSavingDigest(true);
    setError(null);
    try {
      const saved = await fiscalEvents.setDigest(companyId, next);
      setSummary((current) => (current ? { ...current, digest: saved.digest } : current));
    } catch (cause) {
      setError(apiError(cause, t("digest.failed")));
    } finally {
      setSavingDigest(false);
    }
  }

  if (!allowed) return <EmptyState title={t("title")} description={t("noPermission")} />;

  const loading = companies === null || (companyId !== "" && data === null && error === null);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const counter = (key: keyof FiscalEventSummary, onClick: () => void, tone: "default" | "warn" = "default") => (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-[13px] text-text-3">{t(`summary.${key}.label`)}</span>
      <span className={`text-2xl font-semibold tabular-nums ${tone === "warn" && (summary?.[key] ?? 0) > 0 ? "text-warn" : "text-text"}`}>{summary ? summary[key] : "—"}</span>
      <Button variant="ghost" className="self-start px-0" onClick={onClick}>{t(`summary.${key}.action`)}</Button>
    </Card>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      {companies && companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setData(null); setSummary(null); setPage(1); setCompanyId(event.target.value); }}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      {companyId && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {counter("unanswered", () => router.push("/app/products/purchases"))}
          {counter("deadlineSoon", () => router.push("/app/products/purchases"), "warn")}
          {counter("receivedCancellations", () => change({ direction: "received", types: ["110111"], status: undefined, actionable: undefined }), "warn")}
          {counter("rejectedIssued", () => change({ direction: "issued", status: "rejected", types: undefined, actionable: undefined }), "warn")}
        </div>
      )}

      {companyId && <SearchHealth key={companyId} companyId={companyId} canChange={canChange && can("nfe.documents.issue")} />}

      {companyId && summary && canChange && (
        <label className="flex items-start gap-2 text-[13px] text-text">
          <input type="checkbox" className="mt-0.5" checked={summary.digest === true} disabled={savingDigest} onChange={(e) => void toggleDigest(e.target.checked)} />
          <span>{t("digest.label")}<span className="block text-text-3">{t("digest.hint")}</span></span>
        </label>
      )}

      {companyId && (
        <div className="flex flex-wrap items-end gap-3 text-[13px]">
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.from")}</span><Input type="date" value={filter.from ?? ""} max={filter.to} onChange={(e) => change({ from: e.target.value || undefined })} /></label>
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.to")}</span><Input type="date" value={filter.to ?? ""} min={filter.from} onChange={(e) => change({ to: e.target.value || undefined })} /></label>
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.direction")}</span>
            <Select value={filter.direction ?? ""} onChange={(e) => change({ direction: (e.target.value || undefined) as FiscalEventFilter["direction"] })}>
              <option value="">{t("filters.all")}</option>
              <option value="received">{t("direction.received")}</option>
              <option value="issued">{t("direction.issued")}</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.model")}</span>
            <Select value={filter.model ?? ""} onChange={(e) => change({ model: (e.target.value || undefined) as FiscalEventFilter["model"] })}>
              <option value="">{t("filters.all")}</option>
              <option value="nfe">{t("model.nfe")}</option>
              <option value="nfce">{t("model.nfce")}</option>
              <option value="nfse">{t("model.nfse")}</option>
              <option value="cte">{t("model.cte")}</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.type")}</span>
            <Select value={filter.types?.[0] ?? ""} onChange={(e) => change({ types: e.target.value ? [e.target.value] : undefined })}>
              <option value="">{t("filters.all")}</option>
              {COMMON_TYPES.map((type) => <option key={type} value={type}>{t(`types.${type}`)}</option>)}
            </Select>
          </label>
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.status")}</span>
            <Select value={filter.status ?? ""} onChange={(e) => change({ status: (e.target.value || undefined) as FiscalEventFilter["status"] })}>
              <option value="">{t("filters.all")}</option>
              <option value="registered">{t("status.registered")}</option>
              <option value="pending">{t("status.pending")}</option>
              <option value="rejected">{t("status.rejected")}</option>
            </Select>
          </label>
          <label className="flex min-w-[220px] flex-1 flex-col gap-1"><span className="text-text-3">{t("filters.search")}</span><Input type="search" value={search} placeholder={t("filters.searchHint")} onChange={(e) => setSearch(e.target.value)} /></label>
          <label className="flex items-center gap-2 text-text"><input type="checkbox" checked={filter.actionable === true} onChange={(e) => change({ actionable: e.target.checked || undefined })} />{t("filters.actionable")}</label>
          <Button variant="ghost" onClick={() => { setSearch(""); setPage(1); setFilter({}); }}>{t("filters.clear")}</Button>
        </div>
      )}

      {error && <p role="alert" className="banner banner-danger">{error}</p>}

      {loading ? <DataTableSkeleton label={t("loading")} /> : data && data.items.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.description")} />
      ) : data ? (
        <>
          <DataTable columns={columns} rows={data.items} rowKey={(e) => e.id} caption={t("title")} />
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
