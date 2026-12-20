"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, receivedNfse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import type { Company, ReceivedNfse, ReceivedNfseFilter, ReceivedNfsePage } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const TYPING_PAUSE_MS = 300;

/** 14 digits as a CNPJ; anything else as it came (a CPF in the key is padded with zeros). */
function formatTaxId(value: string): string {
  return /^\d{14}$/.test(value) ? value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : value;
}

/**
 * NFS-e recebidas: the notes other providers issued to the company (as taker or intermediary), as
 * the national portal distributed them to its certificate. Opening the page asks the portal nothing.
 */
export default function ReceivedNfsePage() {
  const t = useTranslations("ReceivedNfse");
  const apiError = useApiErrorText();
  const locale = useLocale();
  const { can, fiscalEnvironment } = useAuth();
  const allowed = can("nfse.invoices.view");
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const day = (value: string | null) => (value ? new Intl.DateTimeFormat(tag, { dateStyle: "short" }).format(new Date(value)) : "—");
  const money = (value: number | null) => (value === null ? "—" : new Intl.NumberFormat(tag, { style: "currency", currency: "BRL" }).format(value));

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [filter, setFilter] = useState<ReceivedNfseFilter>({});
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ReceivedNfsePage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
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
      const list = await receivedNfse.list(companyId, filter, page, signal);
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

  const change = (patch: Partial<ReceivedNfseFilter>) => { setPage(1); setFilter((current) => ({ ...current, ...patch })); };

  async function downloadXml(documentId: string, name: string) {
    setError(null);
    try { saveBlob(await receivedNfse.xml(companyId, documentId), name); }
    catch (cause) { setError(apiError(cause, t("xmlFailed"))); }
  }

  const eventName = (type: string) => (t.has(`events.${type}`) ? t(`events.${type}`) : type);

  const columns: Column<ReceivedNfse>[] = [
    { id: "issued", header: t("columns.issued"), cell: (n) => <span className="text-[13px] tabular-nums text-text-2">{day(n.issuedAt ?? n.receivedAt)}</span> },
    {
      id: "provider", header: t("columns.provider"), primary: true,
      cell: (n) => (
        <span className="flex flex-col">
          <span className="font-medium text-text">{n.issuerName ?? formatTaxId(n.issuerTaxId)}</span>
          <span className="text-[13px] text-text-3">{formatTaxId(n.issuerTaxId)}{n.number ? ` · ${t("number", { number: n.number })}` : ""}</span>
        </span>
      ),
    },
    { id: "service", header: t("columns.service"), hideOnMobile: true, cell: (n) => <span className="line-clamp-2 text-[13px] text-text-2">{n.service ?? "—"}</span> },
    { id: "amount", header: t("columns.amount"), align: "right" as const, cell: (n) => <span className="tabular-nums">{money(n.amount)}</span> },
    {
      id: "status", header: t("columns.status"),
      cell: (n) => (
        <span className="flex flex-col gap-1">
          {n.status === "cancelled" ? <Badge variant="danger">{t("status.cancelled")}</Badge> : <Badge variant="gray">{t("status.active")}</Badge>}
          {n.events.map((event) => (
            <button key={event.id} type="button" className="text-left text-[12px] text-text-3 underline" onClick={() => void downloadXml(event.id, `${n.accessKey}-${event.eventType.toLowerCase()}.xml`)} aria-label={t("eventXmlFor", { event: eventName(event.eventType) })}>
              {eventName(event.eventType)} · {day(event.at)}
            </button>
          ))}
        </span>
      ),
    },
    {
      id: "actions", header: t("columns.actions"), action: true, align: "right" as const,
      cell: (n) => <Button variant="ghost" onClick={() => void downloadXml(n.id, `${n.accessKey}-nfse.xml`)} aria-label={t("xmlFor", { key: n.accessKey })}>{t("xml")}</Button>,
    },
  ];

  if (!allowed) return <EmptyState title={t("title")} description={t("noPermission")} />;

  const loading = companies === null || (companyId !== "" && data === null && error === null);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={<Link href="/app/invoices" className="btn btn-secondary">{t("back")}</Link>} />

      {companies && companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setData(null); setPage(1); setCompanyId(event.target.value); }}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      {companyId && (
        <div className="flex flex-wrap items-end gap-3 text-[13px]">
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.from")}</span><Input type="date" value={filter.from ?? ""} max={filter.to} onChange={(e) => change({ from: e.target.value || undefined })} /></label>
          <label className="flex flex-col gap-1"><span className="text-text-3">{t("filters.to")}</span><Input type="date" value={filter.to ?? ""} min={filter.from} onChange={(e) => change({ to: e.target.value || undefined })} /></label>
          <label className="flex min-w-[220px] flex-1 flex-col gap-1"><span className="text-text-3">{t("filters.search")}</span><Input type="search" value={search} placeholder={t("filters.searchHint")} onChange={(e) => setSearch(e.target.value)} /></label>
          <Button variant="ghost" onClick={() => { setSearch(""); setPage(1); setFilter({}); }}>{t("filters.clear")}</Button>
        </div>
      )}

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
